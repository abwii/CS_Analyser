package main

import (
	"context"
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	awsconfig "github.com/aws/aws-sdk-go-v2/config"
	"github.com/aws/aws-sdk-go-v2/feature/s3/manager"
	"github.com/aws/aws-sdk-go-v2/service/s3"
	"github.com/aws/aws-sdk-go-v2/service/sqs"

	"github.com/wbach/cs-analyser/apps/api/internal/admin"
	"github.com/wbach/cs-analyser/apps/api/internal/auth"
	"github.com/wbach/cs-analyser/apps/api/internal/cache"
	"github.com/wbach/cs-analyser/apps/api/internal/config"
	"github.com/wbach/cs-analyser/apps/api/internal/db"
	"github.com/wbach/cs-analyser/apps/api/internal/demos"
	"github.com/wbach/cs-analyser/apps/api/internal/faceit"
	"github.com/wbach/cs-analyser/apps/api/internal/habits"
	"github.com/wbach/cs-analyser/apps/api/internal/health"
	"github.com/wbach/cs-analyser/apps/api/internal/players"
	"github.com/wbach/cs-analyser/apps/api/internal/steamauth"
	"github.com/wbach/cs-analyser/apps/api/internal/teams"
	"github.com/wbach/cs-analyser/apps/api/internal/upload"
	"github.com/wbach/cs-analyser/apps/api/internal/veto"
)

const adminTokenTTL = 8 * time.Hour
const vetoTokenTTL = 4 * time.Hour
const steamTokenTTL = 30 * 24 * time.Hour
const shutdownTimeout = 10 * time.Second

func main() {
	cfg, err := config.Load()
	if err != nil {
		log.Fatal(err)
	}

	ctx := context.Background()

	awsCfg, err := awsconfig.LoadDefaultConfig(ctx, awsconfig.WithRegion(cfg.Region))
	if err != nil {
		log.Fatal(err)
	}

	s3Client := s3.NewFromConfig(awsCfg, func(o *s3.Options) {
		o.UsePathStyle = cfg.S3ForcePathStyle
	})
	//nolint:staticcheck // feature/s3/transfermanager replacement is still pre-1.0 (v0.5.x); revisit once stable, see #59
	uploader := manager.NewUploader(s3Client)
	sqsClient := sqs.NewFromConfig(awsCfg)

	if err := db.Migrate(cfg.DatabaseURL); err != nil {
		log.Fatal(err)
	}

	pool, err := db.Connect(ctx, cfg.DatabaseURL)
	if err != nil {
		log.Fatal(err)
	}
	defer pool.Close()

	if err := admin.EnsureInitialAdmin(ctx, pool, cfg.AdminEmail, cfg.AdminPassword); err != nil {
		log.Fatal(err)
	}

	redisClient, err := cache.Connect(cfg.RedisURL)
	if err != nil {
		log.Fatal(err)
	}
	defer redisClient.Close()

	uploadHandler := upload.NewHandler(uploader, sqsClient, upload.Store{Pool: pool}, cfg.Bucket, cfg.QueueURL)
	uploadRateLimiter := auth.NewRateLimiter(1, 10, cfg.TrustProxy)
	demosRateLimiter := auth.NewRateLimiter(5, 20, cfg.TrustProxy)
	loginRateLimiter := auth.NewRateLimiter(1, 5, cfg.TrustProxy)
	challengeRateLimiter := auth.NewRateLimiter(0.1, 5, cfg.TrustProxy)
	vetoManager := veto.NewManager()
	faceitClient := faceit.NewClient(cfg.FaceitAPIKey)
	steamVerifier := steamauth.NewVerifier(http.DefaultClient)
	steamSummaryClient := steamauth.NewSummaryClient(cfg.SteamAPIKey)

	adminMux := http.NewServeMux()
	adminMux.HandleFunc("/admin/whoami", whoamiHandler)
	adminMux.HandleFunc("GET /admin/users", admin.NewUsersHandler(pool))
	adminMux.HandleFunc("POST /admin/users", admin.NewCreateUserHandler(pool))
	adminMux.HandleFunc("PUT /admin/users/{id}", admin.NewUpdateUserHandler(pool))
	adminMux.HandleFunc("DELETE /admin/users/{id}", admin.NewDeleteUserHandler(pool))
	adminMux.HandleFunc("GET /admin/queue-size", admin.NewQueueSizeHandler(sqsClient, cfg.QueueURL))
	adminMux.HandleFunc("GET /admin/maps", admin.NewListMapsHandler(pool, cfg.PublicBaseURL))
	adminMux.HandleFunc("POST /admin/maps", admin.NewCreateMapHandler(pool, cfg.PublicBaseURL))
	adminMux.HandleFunc("PUT /admin/maps/{id}", admin.NewUpdateMapHandler(pool, cfg.PublicBaseURL))
	adminMux.HandleFunc("DELETE /admin/maps/{id}", admin.NewDeleteMapHandler(pool))
	adminMux.HandleFunc("POST /admin/maps/{id}/image", admin.NewUploadMapImageHandler(pool, s3Client, cfg.Bucket, cfg.PublicBaseURL))
	adminMux.HandleFunc("PUT /admin/maps/{id}/calibration", admin.NewUpdateMapCalibrationHandler(pool, cfg.PublicBaseURL))
	adminMux.HandleFunc("GET /admin/teams", admin.NewListTeamsHandler(pool))
	adminMux.HandleFunc("POST /admin/teams", admin.NewCreateTeamHandler(pool))
	adminMux.HandleFunc("PUT /admin/teams/{id}", admin.NewUpdateTeamHandler(pool))
	adminMux.HandleFunc("PUT /admin/teams/{id}/members", admin.NewUpdateTeamMembersHandler(pool))
	adminMux.HandleFunc("DELETE /admin/teams/{id}", admin.NewDeleteTeamHandler(pool))
	adminMux.HandleFunc("GET /admin/teams/{id}/dashboard", teams.NewDashboardHandler(pool))
	adminMux.HandleFunc("GET /admin/teams/{id}/scouting", teams.NewScoutingHandler(pool, admin.ActiveMapNames(pool)))
	adminMux.HandleFunc("POST /admin/demos/{id}/reprocess", demos.NewReprocessHandler(pool, uploadHandler.Enqueue))
	adminMux.HandleFunc("DELETE /admin/demos/{id}", demos.NewDeleteHandler(pool, s3Client))
	adminMux.HandleFunc("PUT /admin/demos/{id}", demos.NewUpdateDetailsHandler(pool))
	adminMux.HandleFunc("PUT /admin/demos/{id}/teams", demos.NewUpdateTeamsHandler(pool))

	mux := http.NewServeMux()
	mux.HandleFunc("/health", health.NewHandler(pool, redisClient))
	mux.Handle("/upload", uploadRateLimiter.Middleware(auth.RequireAuth(cfg.JWTSecret, auth.ScopeAdmin)(uploadHandler)))
	mux.Handle("/auth/login", loginRateLimiter.Middleware(admin.NewLoginHandler(pool, cfg.JWTSecret, adminTokenTTL)))
	mux.HandleFunc("GET /auth/steam/login", steamauth.NewLoginHandler(cfg.PublicBaseURL+"/auth/steam/callback", cfg.PublicBaseURL))
	mux.HandleFunc("GET /auth/steam/callback", steamauth.NewCallbackHandler(steamVerifier, cfg.JWTSecret, steamTokenTTL, cfg.WebBaseURL))
	mux.Handle("/veto/sessions", auth.RequireAuth(cfg.JWTSecret, auth.ScopeAdmin)(veto.NewCreateSessionHandler(vetoManager, cfg.JWTSecret, vetoTokenTTL)))
	mux.Handle("POST /veto/challenges", challengeRateLimiter.Middleware(veto.NewCreateChallengeHandler(vetoManager, admin.ActiveMapNames(pool), cfg.JWTSecret, vetoTokenTTL)))
	mux.HandleFunc("/veto/ws", veto.NewWebSocketHandler(vetoManager, cfg.JWTSecret, cfg.AllowedOrigins))
	mux.HandleFunc("GET /players/{id}/profile", players.NewProfileHandler(pool, redisClient))
	mux.HandleFunc("GET /players/{id}/positions", players.NewPositionsHandler(pool, cfg.PublicBaseURL))
	mux.HandleFunc("GET /players/{id}/matches", players.NewMatchesHandler(pool, redisClient))
	mux.HandleFunc("GET /players/{id}/habits", habits.NewHandler(pool, redisClient))
	mux.HandleFunc("GET /players/{id}/faceit-stats", players.NewFaceitStatsHandler(faceitClient, redisClient))
	mux.HandleFunc("GET /players/{id}/faceit-matches", players.NewRecentMatchesHandler(faceitClient, redisClient))
	mux.Handle("POST /players/{id}/faceit-matches/{matchId}/import", auth.RequireAuth(cfg.JWTSecret, auth.ScopeAdmin)(players.NewFaceitImportHandler(faceitClient, uploadHandler)))
	mux.Handle("GET /demos", demosRateLimiter.Middleware(auth.RequireAuth(cfg.JWTSecret, auth.ScopeAdmin)(demos.NewListHandler(pool))))
	mux.Handle("GET /demos/uploads", auth.RequireAuth(cfg.JWTSecret, auth.ScopeAdmin)(demos.NewUploadsHandler(pool)))
	mux.Handle("GET /demos/events", auth.RequireAuth(cfg.JWTSecret, auth.ScopeAdmin)(demos.NewEventsHandler(redisClient)))
	mux.Handle("GET /demos/{id}/rounds", auth.RequireAuth(cfg.JWTSecret, auth.ScopeAdmin)(demos.NewRoundsHandler(pool)))
	mux.Handle("GET /demos/{id}/grenades", auth.RequireAuth(cfg.JWTSecret, auth.ScopeAdmin)(demos.NewGrenadesHandler(pool)))
	mux.HandleFunc("GET /players/{id}/steam-summary", steamauth.NewSummaryHandler(steamSummaryClient, redisClient))
	mux.HandleFunc("GET /maps/{id}/image", admin.NewMapImageHandler(pool, s3Client, cfg.Bucket))
	mux.Handle("/admin/", auth.RequireAuth(cfg.JWTSecret, auth.ScopeAdmin)(adminMux))

	handler := auth.SecurityHeaders(auth.CORS(cfg.AllowedOrigins)(mux))

	addr := ":" + cfg.Port
	server := &http.Server{Addr: addr, Handler: handler}

	go func() {
		log.Printf("listening on %s", addr)
		if err := server.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			log.Fatal(err)
		}
	}()

	stop := make(chan os.Signal, 1)
	signal.Notify(stop, os.Interrupt, syscall.SIGTERM)
	<-stop

	log.Print("shutting down")
	shutdownCtx, cancelShutdown := context.WithTimeout(context.Background(), shutdownTimeout)
	defer cancelShutdown()
	if err := server.Shutdown(shutdownCtx); err != nil {
		log.Printf("graceful shutdown timed out, forcing close: %v", err)
		_ = server.Close()
	}
}

func whoamiHandler(w http.ResponseWriter, r *http.Request) {
	claims, ok := auth.ClaimsFromContext(r.Context())
	if !ok {
		http.Error(w, "missing claims", http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	if err := json.NewEncoder(w).Encode(map[string]string{"email": claims.Subject}); err != nil {
		log.Printf("failed to write whoami response: %v", err)
	}
}
