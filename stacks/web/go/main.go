// The Meet Hour starter kit's web app and kit API in Go: net/http, html/template and SQLite, one static binary.
//
//	go run .            http://localhost:8080 (PORT changes the port), host dashboard /host (code "demo")
//	go test ./...
//
// The kit's settings come from the environment. Without Docker they are also read from this folder's .env and from the
// kit folder's .env one level up (next to docker-compose.yml), the way docker compose reads them; values already set
// win. The pages, the kit API and the webhook receivers are in internal/kit, the Meet Hour client in
// internal/meethour, Stripe Checkout in internal/stripe.
package main

import (
	"cmp"
	"context"
	"embed"
	"errors"
	"flag"
	"fmt"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	_ "time/tzdata" // KIT_TIMEZONE works without the system's time zone files

	"starterkit/internal/kit"
)

// The templates and the static files (CSS, page scripts) are built into the binary. The kit's own data stays on disk
// next to it: kit/catalog.json, kit.config.json and the theme photos in static/themes (scripts/create-kit.mjs writes
// them), and the SQLite file in data/.
//
//go:embed templates static/css static/js static/favicon.ico static/robots.txt
var assets embed.FS

func main() {
	healthcheck := flag.Bool("healthcheck", false, "ask this machine's /api/kit/health and exit 0 when it answers (Docker HEALTHCHECK)")
	flag.Parse()
	port := cmp.Or(os.Getenv("PORT"), "8080")
	if *healthcheck {
		os.Exit(checkHealth(port))
	}

	root := os.Getenv("KIT_ROOT")
	if root == "" {
		var err error
		if root, err = os.Getwd(); err != nil {
			log.Fatal(err)
		}
	}
	kit.LoadEnvFiles(root)

	k, err := kit.New(kit.Options{Root: root, Assets: assets, SelfURL: "http://127.0.0.1:" + port})
	if err != nil {
		log.Fatal(err)
	}
	defer k.Close()

	srv := &http.Server{
		Addr:              "0.0.0.0:" + port,
		Handler:           k.Handler(),
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       30 * time.Second,
		WriteTimeout:      60 * time.Second,
		IdleTimeout:       120 * time.Second,
	}
	// docker compose stop sends SIGTERM: finish the requests in flight, then close the database.
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	go func() {
		<-ctx.Done()
		shutdown, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		_ = srv.Shutdown(shutdown)
	}()

	log.Printf("Meet Hour starter kit on http://localhost:%s (%s mode)", port, k.Mode())
	if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
		log.Fatal(err)
	}
}

// checkHealth is the Docker HEALTHCHECK: the distroless image has no shell, curl or wget, so the binary asks itself.
func checkHealth(port string) int {
	client := &http.Client{Timeout: 2 * time.Second}
	res, err := client.Get(fmt.Sprintf("http://127.0.0.1:%s/api/kit/health", port))
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		return 1
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		fmt.Fprintln(os.Stderr, "health:", res.Status)
		return 1
	}
	return 0
}
