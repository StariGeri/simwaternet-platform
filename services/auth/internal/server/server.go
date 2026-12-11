// Package server runs an HTTP server that shuts down gracefully.
package server

import (
	"context"
	"errors"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"
)

// How long requests that are already being handled may take to finish once
// the process has been asked to stop.
const shutdownTimeout = 20 * time.Second

// Run serves handler on addr until the process receives SIGTERM or SIGINT.
// It then stops accepting connections and waits for the requests in flight
// before it returns. Without this, every replica that an autoscaler or a
// rollout removes would drop the requests it was serving at that moment.
func Run(addr string, handler http.Handler) error {
	srv := &http.Server{
		Addr:              addr,
		Handler:           handler,
		ReadHeaderTimeout: 10 * time.Second,
	}

	failed := make(chan error, 1)
	go func() {
		if err := srv.ListenAndServe(); !errors.Is(err, http.ErrServerClosed) {
			failed <- err
		}
	}()

	stop := make(chan os.Signal, 1)
	signal.Notify(stop, syscall.SIGTERM, os.Interrupt)

	select {
	case err := <-failed:
		return err
	case sig := <-stop:
		log.Printf("received %s, finishing requests in flight", sig)
	}

	ctx, cancel := context.WithTimeout(context.Background(), shutdownTimeout)
	defer cancel()
	return srv.Shutdown(ctx)
}
