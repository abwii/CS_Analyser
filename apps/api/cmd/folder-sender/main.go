// Command folder-sender watches a folder and sends the demos put in it.
package main

import (
	"bufio"
	"context"
	"errors"
	"flag"
	"fmt"
	"os"
	"os/signal"
	"path/filepath"
	"strings"
	"syscall"
	"time"

	"github.com/wbach/cs-analyser/apps/api/internal/foldersender"
)

const scanEvery = 10 * time.Second

func main() {
	path := flag.String("settings", "", "file that keeps the settings (default: in the settings of your account)")
	setup := flag.Bool("setup", false, "change the connection code or the folder")
	flag.Parse()

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	err := run(ctx, *path, *setup)
	stop()
	if errors.Is(err, context.Canceled) {
		return
	}
	say("%v", err)
	// A window opened with a double click would close before anyone can read it.
	if info, statErr := os.Stdin.Stat(); statErr == nil && info.Mode()&os.ModeCharDevice != 0 {
		fmt.Print("Press Enter to close.")
		_, _ = bufio.NewReader(os.Stdin).ReadString('\n')
	}
	os.Exit(1)
}

func say(format string, args ...any) {
	fmt.Printf(time.Now().Format("15:04:05")+"  "+format+"\n", args...)
}

// run only ends with an error, the one of the context when the person stops it.
func run(ctx context.Context, path string, setup bool) error {
	if path == "" {
		var err error
		if path, err = foldersender.DefaultPath(); err != nil {
			return err
		}
	}
	settings, err := foldersender.Load(path)
	if err != nil {
		return fmt.Errorf("the settings cannot be read (%s): %w", path, err)
	}
	client := foldersender.NewClient(settings, say)
	if setup || !settings.Ready() {
		if err := ask(ctx, client); err != nil {
			return err
		}
	} else if destination, err := client.Destination(ctx); err == nil {
		say("Demos go to %s, as %s", destination.TeamName, destination.MatchType)
	} else if errors.Is(err, foldersender.ErrRevoked) {
		return fmt.Errorf("%w: start again with -setup and a new one", err)
	}

	folder := foldersender.Folder{Path: settings.Folder}
	say("Watching %s. Leave this window open, or press Ctrl+C to stop.", settings.Folder)
	reachable := true
	for {
		files, err := folder.Settled(settings.Sent, time.Now())
		if err != nil && reachable {
			say("The folder cannot be read, trying again until it can: %v", err)
		}
		reachable = err == nil
		if err := client.SendAll(ctx, files); errors.Is(err, foldersender.ErrRevoked) {
			return fmt.Errorf("%w: start again with -setup and a new one", err)
		} else if err != nil {
			return err
		}
		if err := foldersender.Sleep(ctx, scanEvery); err != nil {
			return err
		}
	}
}

// ask sets the program up. Nothing is saved until the code works.
func ask(ctx context.Context, client *foldersender.Client) error {
	settings, input := client.Settings, bufio.NewReader(os.Stdin)
	question := func(text string) (string, error) {
		fmt.Print(text + "\n> ")
		answer, err := input.ReadString('\n')
		return strings.Trim(strings.TrimSpace(answer), `"`), err
	}

	for {
		code, err := question("Paste the connection code, from the Demos page of the site:")
		if err != nil {
			return err
		}
		if settings.Server, settings.Token, err = foldersender.ParseCode(code); err != nil {
			say("%v", err)
			continue
		}
		destination, err := client.Destination(ctx)
		if err != nil {
			say("The site did not accept it: %v", err)
			continue
		}
		say("Demos will go to %s, as %s", destination.TeamName, destination.MatchType)
		break
	}

	var waiting []foldersender.File
	for {
		folder, err := question("Folder to watch:")
		if err != nil {
			return err
		}
		if settings.Folder, err = filepath.Abs(folder); err != nil || folder == "" {
			continue
		}
		if waiting, err = (&foldersender.Folder{Path: settings.Folder}).Demos(settings.Sent); err != nil {
			say("This folder cannot be read: %v", err)
			continue
		}
		break
	}
	if len(waiting) > 0 {
		answer, err := question(fmt.Sprintf("%d demos are already there. Send them too? (y/N)", len(waiting)))
		if err != nil {
			return err
		}
		if !strings.HasPrefix(strings.ToLower(answer), "y") {
			for _, file := range waiting {
				settings.Sent[file.Key()] = true
			}
		}
	}
	return settings.Save()
}
