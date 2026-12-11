package config

import (
	"log"
	"os"
	"strings"
)

type Config struct {
	Port         string
	AuthURL      string
	CityURL      string
	SimURL       string
	JWTPublicKey string
}

func Load() *Config {
	cfg := &Config{
		Port:         getEnv("PORT", "8080"),
		AuthURL:      required("AUTH_URL"),
		CityURL:      required("CITY_URL"),
		SimURL:       required("SIM_URL"),
		JWTPublicKey: required("JWT_PUBLIC_KEY"),
	}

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
