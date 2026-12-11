package config

import (
	"log"
	"os"
	"strings"
)

type Config struct {
	DatabaseURL   string
	Port          string
	JWTPrivateKey string
	JWTPublicKey  string

	// The administrator account that is guaranteed to exist. Optional: when
	// both are set, the service creates the account or resets its password
	// on start.
	AdminEmail    string
	AdminPassword string
}

func Load() *Config {
	cfg := &Config{
		DatabaseURL:   required("DATABASE_URL"),
		Port:          getEnv("PORT", "8080"),
		JWTPrivateKey: required("JWT_PRIVATE_KEY"),
		JWTPublicKey:  required("JWT_PUBLIC_KEY"),
		AdminEmail:    os.Getenv("ADMIN_EMAIL"),
		AdminPassword: os.Getenv("ADMIN_PASSWORD"),
	}

	// Support \n-escaped PEM keys from env vars
	cfg.JWTPrivateKey = strings.ReplaceAll(cfg.JWTPrivateKey, `\n`, "\n")
	cfg.JWTPublicKey = strings.ReplaceAll(cfg.JWTPublicKey, `\n`, "\n")

	return cfg
}

func required(key string) string {
	val := os.Getenv(key)
	if val == "" {
		log.Fatalf("required environment variable %s is not set", key)
	}
	return val
}

func getEnv(key, fallback string) string {
	if val := os.Getenv(key); val != "" {
		return val
	}
	return fallback
}
