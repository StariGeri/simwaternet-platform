package main

import (
	"log"

	"github.com/StariGeri/sim-iem-v2/services/auth/internal/auth"
	"github.com/StariGeri/sim-iem-v2/services/auth/internal/config"
	"github.com/StariGeri/sim-iem-v2/services/auth/internal/database"
	"github.com/StariGeri/sim-iem-v2/services/auth/internal/jwt"
	"github.com/StariGeri/sim-iem-v2/services/auth/internal/server"
)

func main() {
	cfg := config.Load()

	db, err := database.Connect(cfg.DatabaseURL)
	if err != nil {
		log.Fatalf("failed to connect to database: %v", err)
	}
	defer db.Close()

	jwtService, err := jwt.NewService(cfg.JWTPrivateKey, cfg.JWTPublicKey)
	if err != nil {
		log.Fatalf("failed to initialize JWT service: %v", err)
	}

	authService := auth.NewService(db, jwtService)

	if cfg.AdminEmail != "" && cfg.AdminPassword != "" {
		if err := authService.EnsureAdmin(cfg.AdminEmail, cfg.AdminPassword); err != nil {
			log.Fatalf("failed to ensure the administrator account: %v", err)
		}
		log.Printf("administrator account %s is in place", cfg.AdminEmail)
	}
	handler := auth.NewHandler(authService)

	r := newRouter(handler)

	log.Printf("auth service starting on :%s", cfg.Port)
	if err := server.Run(":"+cfg.Port, r); err != nil {
		log.Fatalf("server failed: %v", err)
	}
	log.Print("stopped")
}
