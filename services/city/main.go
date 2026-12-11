package main

import (
	"log"
	"net/http"

	"github.com/go-chi/chi/v5"

	"github.com/StariGeri/sim-iem-v2/services/city/internal/city"
	"github.com/StariGeri/sim-iem-v2/services/city/internal/config"
	"github.com/StariGeri/sim-iem-v2/services/city/internal/database"
	"github.com/StariGeri/sim-iem-v2/services/city/internal/middleware"
	"github.com/StariGeri/sim-iem-v2/services/city/internal/server"
)

func main() {
	cfg := config.Load()

	db, err := database.Connect(cfg.DatabaseURL)
	if err != nil {
		log.Fatalf("failed to connect to database: %v", err)
	}
	defer db.Close()

	svc := city.NewService(db, cfg.SimURL)
	handler := city.NewHandler(svc)

	r := chi.NewRouter()

	r.Get("/health", func(w http.ResponseWriter, r *http.Request) {
		middleware.WriteJSON(w, http.StatusOK, map[string]string{"status": "ok", "service": "city"})
	})

	r.Get("/list", handler.ListCities)
	r.Post("/generate", handler.GenerateCity)

	r.Route("/{id}", func(r chi.Router) {
		r.Get("/", handler.GetCity)
		r.Delete("/", handler.DeleteCity)
		r.Patch("/buildings/{buildingId}", handler.UpdateBuilding)

		// Sharing
		r.Get("/shares", handler.ListShares)
		r.Post("/shares", handler.ShareCity)
		r.Delete("/shares/{userId}", handler.UnshareCity)
	})

	log.Printf("city service starting on :%s", cfg.Port)
	if err := server.Run(":"+cfg.Port, r); err != nil {
		log.Fatalf("server failed: %v", err)
	}
	log.Print("stopped")
}
