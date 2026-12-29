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

	"github.com/wbach/cs-analyser/apps/api/internal/access"
	"github.com/wbach/cs-analyser/apps/api/internal/admin"
	"github.com/wbach/cs-analyser/apps/api/internal/auth"
	"github.com/wbach/cs-analyser/apps/api/internal/cache"
	"github.com/wbach/cs-analyser/apps/api/internal/config"
	"github.com/wbach/cs-analyser/apps/api/internal/db"
	"github.com/wbach/cs-analyser/apps/api/internal/demos"
	"github.com/wbach/cs-analyser/apps/api/internal/discord"
	"github.com/wbach/cs-analyser/apps/api/internal/duels"
	"github.com/wbach/cs-analyser/apps/api/internal/faceit"
	"github.com/wbach/cs-analyser/apps/api/internal/grenades"
	"github.com/wbach/cs-analyser/apps/api/internal/habits"
	"github.com/wbach/cs-analyser/apps/api/internal/health"
	"github.com/wbach/cs-analyser/apps/api/internal/mapimages"
	"github.com/wbach/cs-analyser/apps/api/internal/monitoring"
	"github.com/wbach/cs-analyser/apps/api/internal/personal"
	"github.com/wbach/cs-analyser/apps/api/internal/players"
	"github.com/wbach/cs-analyser/apps/api/internal/practices"
	"github.com/wbach/cs-analyser/apps/api/internal/preparation"
	"github.com/wbach/cs-analyser/apps/api/internal/progress"
	"github.com/wbach/cs-analyser/apps/api/internal/quiz"
	"github.com/wbach/cs-analyser/apps/api/internal/retention"
	"github.com/wbach/cs-analyser/apps/api/internal/review"
	"github.com/wbach/cs-analyser/apps/api/internal/seasons"
	"github.com/wbach/cs-analyser/apps/api/internal/steamauth"
	"github.com/wbach/cs-analyser/apps/api/internal/strats"
	"github.com/wbach/cs-analyser/apps/api/internal/teams"
	"github.com/wbach/cs-analyser/apps/api/internal/teamwork"
	"github.com/wbach/cs-analyser/apps/api/internal/upload"
	"github.com/wbach/cs-analyser/apps/api/internal/veto"
	"github.com/wbach/cs-analyser/apps/api/internal/weapons"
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

	teamRole := func(ctx context.Context, viewer access.Viewer, teamID int64) (access.Role, error) {
		return access.TeamRole(ctx, pool, viewer, teamID)
	}
	uploadHandler := upload.NewHandler(uploader, sqsClient, upload.Store{Pool: pool}, teamRole, cfg.Bucket, cfg.QueueURL)
	partUploads := upload.Parts{Handler: uploadHandler, Pool: pool, Store: s3Client}
	cleanCtx, stopCleaning := context.WithCancel(ctx)
	defer stopCleaning()
	go partUploads.Clean(cleanCtx)
	partsRateLimiter := auth.NewRateLimiter(10, 40, cfg.TrustProxy)
	uploadRateLimiter := auth.NewRateLimiter(1, 10, cfg.TrustProxy)
	demosRateLimiter := auth.NewRateLimiter(5, 20, cfg.TrustProxy)
	loginRateLimiter := auth.NewRateLimiter(1, 5, cfg.TrustProxy)
	challengeRateLimiter := auth.NewRateLimiter(0.1, 5, cfg.TrustProxy)
	discordRateLimiter := auth.NewRateLimiter(0.1, 5, cfg.TrustProxy)
	guard := access.Guard{Pool: pool}
	discordHandler := discord.NewHandler(pool)
	discordCtx, stopDiscord := context.WithCancel(ctx)
	defer stopDiscord()
	go discord.NewWorker(pool, cfg.WebBaseURL).Run(discordCtx)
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
	mapImporter := mapimages.NewImporter(pool, s3Client, cfg.Bucket, cfg.MapImagesURL)
	if cfg.MapImagesURL != "" {
		importCtx, stopImport := context.WithCancel(ctx)
		defer stopImport()
		go mapImporter.Run(importCtx)
	}

	adminMux.HandleFunc("GET /admin/queue-size", admin.NewQueueSizeHandler(sqsClient, cfg.QueueURL))
	demoFiles := retention.Files{Pool: pool, Storage: s3Client, Bucket: cfg.Bucket, Days: cfg.DemoRetentionDays}
	go demoFiles.Run(cleanCtx)
	adminMux.HandleFunc("GET /admin/storage", demoFiles.Usage)
	watcher := monitoring.Watcher{Pool: pool}
	if cfg.AlertWebhookURL != "" {
		webhook, err := discord.NewWebhook(cfg.AlertWebhookURL)
		if err != nil {
			log.Fatalf("ALERT_WEBHOOK_URL: %v", err)
		}
		watcher.Tell = webhook.Send
	}
	go watcher.Run(cleanCtx)
	requests := monitoring.NewRequests()
	adminMux.HandleFunc("GET /admin/monitoring", monitoring.NewHandler(pool, requests, watcher.Tell != nil))
	adminMux.HandleFunc("GET /admin/maps", admin.NewListMapsHandler(pool, cfg.PublicBaseURL))
	adminMux.HandleFunc("POST /admin/maps", admin.NewCreateMapHandler(pool, cfg.PublicBaseURL, mapImporter.Wake))
	adminMux.HandleFunc("PUT /admin/maps/{id}", admin.NewUpdateMapHandler(pool, cfg.PublicBaseURL, mapImporter.Wake))
	adminMux.HandleFunc("DELETE /admin/maps/{id}", admin.NewDeleteMapHandler(pool))
	adminMux.HandleFunc("POST /admin/maps/{id}/image", admin.NewUploadMapImageHandler(pool, s3Client, cfg.Bucket, cfg.PublicBaseURL))
	adminMux.HandleFunc("PUT /admin/teams/{id}/example", teams.NewExampleHandler(pool))
	adminMux.HandleFunc("PUT /admin/maps/{id}/calibration", admin.NewUpdateMapCalibrationHandler(pool, cfg.PublicBaseURL))

	mux := http.NewServeMux()
	mux.HandleFunc("/health", health.NewHandler(pool, redisClient))
	mux.Handle("/upload", uploadRateLimiter.Middleware(guard.SignedIn(uploadHandler.ServeHTTP)))
	mux.Handle("POST /uploads", uploadRateLimiter.Middleware(partUploads.Sender(partUploads.Start)))
	mux.Handle("GET /uploads/destination", partsRateLimiter.Middleware(partUploads.Sender(partUploads.Destination)))
	mux.Handle("GET /uploads/{id}", partsRateLimiter.Middleware(partUploads.Sender(partUploads.Get)))
	mux.Handle("PUT /uploads/{id}/parts/{number}", partsRateLimiter.Middleware(partUploads.Sender(partUploads.Put)))
	mux.Handle("POST /uploads/{id}/complete", partsRateLimiter.Middleware(partUploads.Sender(partUploads.Complete)))
	mux.Handle("DELETE /uploads/{id}", partsRateLimiter.Middleware(partUploads.Sender(partUploads.Delete)))
	mux.Handle("/auth/login", loginRateLimiter.Middleware(admin.NewLoginHandler(pool, cfg.JWTSecret, adminTokenTTL)))
	mux.HandleFunc("GET /auth/steam/login", steamauth.NewLoginHandler(cfg.PublicBaseURL+"/auth/steam/callback", cfg.PublicBaseURL))
	mux.HandleFunc("GET /auth/steam/callback", steamauth.NewCallbackHandler(steamVerifier, cfg.JWTSecret, steamTokenTTL, cfg.WebBaseURL))
	mux.Handle("/veto/sessions", auth.RequireAuth(cfg.JWTSecret, auth.ScopeAdmin)(veto.NewCreateSessionHandler(vetoManager, cfg.JWTSecret, vetoTokenTTL)))
	mux.Handle("POST /veto/challenges", challengeRateLimiter.Middleware(veto.NewCreateChallengeHandler(vetoManager, admin.ActiveMapNames(pool), cfg.JWTSecret, vetoTokenTTL)))
	mux.HandleFunc("/veto/ws", veto.NewWebSocketHandler(vetoManager, cfg.JWTSecret, cfg.AllowedOrigins))
	mux.Handle("GET /account", guard.SignedIn(players.NewAccountHandler(pool, cfg.OpenTeamCreation)))
	mux.Handle("PUT /account", guard.SignedIn(players.NewUpdateAccountHandler(pool)))
	personalData := personal.Handler{
		Pool: pool, Storage: s3Client, ForgetUploads: partUploads.ForgetAll,
		ForgetCaches: func(ctx context.Context, steamID int64) error { return cache.ForgetPlayer(ctx, redisClient, steamID) },
	}
	mux.Handle("GET /account/export", challengeRateLimiter.Middleware(guard.SignedIn(personalData.Export)))
	mux.Handle("DELETE /account", challengeRateLimiter.Middleware(guard.SignedIn(personalData.Erase)))
	mux.Handle("DELETE /account/erasure", guard.SignedIn(personalData.Restore))
	mux.Handle("GET /account/upload-tokens", guard.SignedIn(partUploads.ListTokens))
	mux.Handle("POST /account/upload-tokens", uploadRateLimiter.Middleware(guard.SignedIn(partUploads.CreateToken)))
	mux.Handle("DELETE /account/upload-tokens/{id}", guard.SignedIn(partUploads.DeleteToken))
	mux.Handle("GET /players", demosRateLimiter.Middleware(guard.SignedIn(players.NewSearchHandler(pool))))
	mux.Handle("GET /players/{id}/profile", guard.ReadPlayer(players.NewProfileHandler(pool, redisClient)))
	mux.Handle("GET /players/{id}/positions", guard.ReadPlayer(players.NewPositionsHandler(pool, cfg.PublicBaseURL)))
	mux.Handle("GET /players/{id}/matches", guard.ReadPlayer(players.NewMatchesHandler(pool, redisClient)))
	mux.Handle("GET /players/{id}/habits", guard.ReadPlayer(habits.NewHandler(pool, redisClient)))
	mux.Handle("GET /players/{id}/weapons", guard.ReadPlayer(weapons.NewHandler(pool)))
	mux.Handle("GET /players/{id}/faceit-stats", guard.ReadPlayer(players.NewFaceitStatsHandler(faceitClient, redisClient)))
	mux.Handle("GET /players/{id}/faceit-matches", guard.ReadPlayer(players.NewRecentMatchesHandler(faceitClient, redisClient)))
	mux.Handle("POST /players/{id}/faceit-matches/{matchId}/import", uploadRateLimiter.Middleware(guard.SignedIn(players.NewFaceitImportHandler(faceitClient, uploadHandler))))
	mux.Handle("GET /players/{id}/steam-summary", guard.SignedIn(steamauth.NewSummaryHandler(steamSummaryClient, redisClient)))
	mux.Handle("GET /teams", guard.SignedIn(teams.NewListHandler(pool)))
	mux.Handle("POST /teams", demosRateLimiter.Middleware(guard.SignedIn(teams.NewCreateHandler(pool, cfg.OpenTeamCreation))))
	mux.Handle("PUT /teams/{id}", guard.ManageTeam(teams.NewUpdateHandler(pool)))
	mux.Handle("DELETE /teams/{id}", guard.ManageTeam(teams.NewDeleteHandler(pool)))
	mux.Handle("GET /teams/{id}/members", guard.ReadTeam(teams.NewMembersHandler(pool)))
	mux.Handle("PUT /teams/{id}/members/{playerId}", guard.ManageTeam(teams.NewSetRoleHandler(pool)))
	mux.Handle("DELETE /teams/{id}/members/{playerId}", guard.ReadTeam(teams.NewLeaveHandler(pool)))
	mux.Handle("POST /teams/{id}/invites", guard.ManageTeam(teams.NewInviteHandler(pool)))
	mux.Handle("POST /invites/{token}", challengeRateLimiter.Middleware(guard.SignedIn(teams.NewJoinHandler(pool))))
	mux.Handle("GET /teams/{id}/dashboard", guard.ReadTeam(teams.NewDashboardHandler(pool)))
	mux.Handle("GET /teams/{id}/scouting", guard.ReadTeam(teams.NewScoutingHandler(pool, admin.ActiveMapNames(pool))))
	mux.Handle("GET /teams/{id}/lineups", guard.ReadTeam(teams.NewLineupsHandler(pool)))
	mux.Handle("GET /teams/{id}/changes", demosRateLimiter.Middleware(guard.ReadTeam(teams.NewChangesHandler(pool))))
	mux.Handle("GET /teams/{id}/dossier", demosRateLimiter.Middleware(guard.ReadTeam(teams.NewDossierHandler(pool))))
	mux.Handle("GET /teams/{id}/strats", guard.ReadTeam(strats.NewBookHandler(pool)))
	mux.Handle("POST /teams/{id}/strats", guard.ManageTeam(strats.NewCreateHandler(pool)))
	mux.Handle("GET /teams/{id}/strats/draft", demosRateLimiter.Middleware(guard.ReadTeam(strats.NewDraftHandler(pool))))
	mux.Handle("POST /teams/{id}/strats/starter", guard.ManageTeam(strats.NewStarterHandler(pool)))
	mux.Handle("GET /teams/{id}/strats/recognition", demosRateLimiter.Middleware(guard.ReadTeam(strats.NewRecognitionHandler(pool))))
	mux.Handle("GET /teams/{id}/teamwork", demosRateLimiter.Middleware(guard.ReadTeam(teamwork.NewHandler(pool))))
	mux.Handle("GET /teams/{id}/progress", demosRateLimiter.Middleware(guard.ReadTeam(progress.NewHandler(pool))))
	mux.Handle("POST /teams/{id}/goals", guard.ManageTeam(progress.NewCreateGoalHandler(pool)))
	mux.Handle("DELETE /teams/{id}/goals/{goalId}", guard.ManageTeam(progress.NewDeleteGoalHandler(pool)))
	mux.Handle("GET /teams/{id}/quiz", demosRateLimiter.Middleware(guard.ReadTeam(quiz.NewHandler(pool))))
	mux.Handle("GET /teams/{id}/openings", demosRateLimiter.Middleware(guard.ReadTeam(strats.NewExplorerHandler(pool))))
	mux.Handle("GET /teams/{id}/grenades", demosRateLimiter.Middleware(guard.ReadTeam(grenades.NewLibraryHandler(pool, cfg.PublicBaseURL))))
	mux.Handle("GET /teams/{id}/grenade-book", guard.ReadTeam(grenades.NewBookHandler(pool)))
	mux.Handle("POST /teams/{id}/grenade-book", guard.ManageTeam(grenades.NewSaveHandler(pool)))
	mux.Handle("DELETE /teams/{id}/grenade-book/{grenadeId}", guard.ManageTeam(grenades.NewDeleteHandler(pool)))
	mux.Handle("GET /teams/{id}/duels", demosRateLimiter.Middleware(guard.ReadTeam(duels.NewHandler(pool, cfg.PublicBaseURL))))
	mux.Handle("POST /teams/{id}/strats/group", guard.ManageTeam(strats.NewGroupHandler(pool)))
	mux.Handle("GET /teams/{id}/strats/accuracy", demosRateLimiter.Middleware(guard.ReadTeam(strats.NewAccuracyHandler(pool))))
	mux.Handle("PUT /teams/{id}/round-strats", guard.ManageTeam(strats.NewConfirmHandler(pool)))
	mux.Handle("GET /teams/{id}/strats/{stratId}/practice", demosRateLimiter.Middleware(guard.ReadTeam(strats.NewPracticeHandler(pool))))
	mux.Handle("PUT /teams/{id}/strats/{stratId}", guard.ManageTeam(strats.NewUpdateHandler(pool)))
	mux.Handle("DELETE /teams/{id}/strats/{stratId}", guard.ManageTeam(strats.NewDeleteHandler(pool)))
	mux.Handle("GET /teams/{id}/seasons", guard.ReadTeam(seasons.NewListHandler(pool)))
	mux.Handle("POST /teams/{id}/seasons", guard.ManageTeam(seasons.NewSaveHandler(pool)))
	mux.Handle("GET /teams/{id}/seasons/{seasonId}", guard.ReadTeam(seasons.NewReportHandler(pool)))
	mux.Handle("PUT /teams/{id}/seasons/{seasonId}", guard.ManageTeam(seasons.NewSaveHandler(pool)))
	mux.Handle("DELETE /teams/{id}/seasons/{seasonId}", guard.ManageTeam(seasons.NewDeleteHandler(pool)))
	mux.Handle("GET /practices", guard.SignedIn(practices.NewListHandler(pool)))
	mux.Handle("POST /teams/{id}/practices", guard.ManageTeam(practices.NewCreateHandler(pool)))
	mux.Handle("GET /teams/{id}/practices/{practiceId}", demosRateLimiter.Middleware(guard.ReadTeam(practices.NewHandler(pool))))
	mux.Handle("PUT /teams/{id}/practices/{practiceId}", guard.ManageTeam(practices.NewUpdateHandler(pool)))
	mux.Handle("DELETE /teams/{id}/practices/{practiceId}", guard.ManageTeam(practices.NewDeleteHandler(pool)))
	mux.Handle("PUT /teams/{id}/practices/{practiceId}/presence", guard.ReadTeam(practices.NewPresenceHandler(pool)))
	mux.Handle("GET /matches", guard.SignedIn(preparation.NewListHandler(pool)))
	mux.Handle("POST /teams/{id}/matches", guard.ManageTeam(preparation.NewCreateHandler(pool)))
	mux.Handle("GET /teams/{id}/matches/{matchId}", demosRateLimiter.Middleware(guard.ReadTeam(preparation.NewHandler(pool, admin.ActiveMapNames(pool)))))
	mux.Handle("PUT /teams/{id}/matches/{matchId}", guard.ManageTeam(preparation.NewUpdateHandler(pool)))
	mux.Handle("DELETE /teams/{id}/matches/{matchId}", guard.ManageTeam(preparation.NewDeleteHandler(pool)))
	mux.Handle("PUT /teams/{id}/matches/{matchId}/instructions", guard.ManageTeam(preparation.NewInstructionsHandler(pool)))
	mux.Handle("GET /demos", demosRateLimiter.Middleware(guard.SignedIn(demos.NewListHandler(pool))))
	mux.Handle("GET /demos/uploads", guard.SignedIn(demos.NewUploadsHandler(pool)))
	mux.Handle("GET /demos/events", guard.SignedIn(demos.NewEventsHandler(pool, redisClient)))
	mux.Handle("PUT /demos/{id}", guard.ManageDemo(demos.NewUpdateDetailsHandler(pool)))
	mux.Handle("DELETE /demos/{id}", guard.ManageDemo(demos.NewDeleteHandler(pool, s3Client)))
	mux.Handle("POST /demos/{id}/reprocess", demosRateLimiter.Middleware(guard.ManageDemo(demos.NewReprocessHandler(pool, uploadHandler.Enqueue))))
	mux.Handle("PUT /demos/{id}/teams", guard.ManageDemo(demos.NewUpdateTeamsHandler(pool)))
	mux.Handle("GET /demos/{id}/rounds", guard.ReadDemo(demos.NewRoundsHandler(pool)))
	mux.Handle("GET /demos/{id}/report", guard.ReadDemo(demos.NewReportHandler(pool)))
	mux.Handle("GET /demos/{id}/grenades", guard.ReadDemo(demos.NewGrenadesHandler(pool)))
	mux.Handle("GET /demos/{id}/replay", guard.ReadDemo(demos.NewReplayHandler(pool, cfg.PublicBaseURL)))
	mux.Handle("GET /demos/{id}/replay/rounds/{round}", guard.ReadDemo(demos.NewRoundReplayHandler(pool, s3Client)))
	mux.Handle("GET /demos/{id}/review", guard.ReadDemo(review.NewDemoHandler(pool)))
	mux.Handle("GET /notes", guard.SignedIn(review.NewListHandler(pool)))
	mux.Handle("POST /teams/{id}/notes", demosRateLimiter.Middleware(guard.ReadTeam(review.NewCreateHandler(pool))))
	mux.Handle("PUT /teams/{id}/notes/{noteId}/status", guard.ReadTeam(review.NewStatusHandler(pool)))
	mux.Handle("DELETE /teams/{id}/notes/{noteId}", guard.ReadTeam(review.NewDeleteHandler(pool)))
	mux.Handle("GET /teams/{id}/discord", guard.SignedIn(discordHandler.Captain(discordHandler.Get)))
	mux.Handle("PUT /teams/{id}/discord", guard.SignedIn(discordHandler.Captain(discordHandler.Save)))
	mux.Handle("DELETE /teams/{id}/discord", guard.SignedIn(discordHandler.Captain(discordHandler.Delete)))
	mux.Handle("POST /teams/{id}/discord/test", discordRateLimiter.Middleware(guard.SignedIn(discordHandler.Captain(discordHandler.Test))))
	mux.HandleFunc("GET /maps/{id}/image", admin.NewMapImageHandler(pool, s3Client, cfg.Bucket))
	mux.HandleFunc("GET /maps/{name}/images/{kind}", mapimages.NewImageHandler(pool, s3Client, cfg.Bucket))
	mux.Handle("/admin/", auth.RequireAuth(cfg.JWTSecret, auth.ScopeAdmin)(adminMux))

	measured := requests.Middleware(map[string]bool{"/demos/events": true, "/veto/ws": true}, mux)
	handler := auth.SecurityHeaders(auth.CORS(cfg.AllowedOrigins)(access.Identify(cfg.JWTSecret)(measured)))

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
