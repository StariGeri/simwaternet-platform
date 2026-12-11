package main

import (
	"log"

	"github.com/StariGeri/sim-iem-v2/services/gateway/internal/config"
	"github.com/StariGeri/sim-iem-v2/services/gateway/internal/middleware"
	"github.com/StariGeri/sim-iem-v2/services/gateway/internal/proxy"
	"github.com/StariGeri/sim-iem-v2/services/gateway/internal/server"
)

func main() {
	cfg := config.Load()

	jwtAuth, err := middleware.NewJWTAuth(cfg.JWTPublicKey)
	if err != nil {
		log.Fatalf("failed to initialize JWT auth: %v", err)
	}

	authProxy, err := proxy.NewReverseProxy(cfg.AuthURL)
	if err != nil {
		log.Fatalf("failed to create auth proxy: %v", err)
	}

	cityProxy, err := proxy.NewReverseProxy(cfg.CityURL)
	if err != nil {
		log.Fatalf("failed to create city proxy: %v", err)
	}

	simProxy, err := proxy.NewReverseProxy(cfg.SimURL)
	if err != nil {
		log.Fatalf("failed to create simulation proxy: %v", err)
	}

	r := newRouter(jwtAuth, upstreams{auth: authProxy, city: cityProxy, sim: simProxy})

	log.Printf("gateway starting on :%s", cfg.Port)
	if err := server.Run(":"+cfg.Port, r); err != nil {
		log.Fatalf("server failed: %v", err)
	}
	log.Print("stopped")
}
