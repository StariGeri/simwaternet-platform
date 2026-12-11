package config

import (
	"log"
	"os"
)

type Config struct {
	DatabaseURL string
	SimURL      string
	Port        string
}

func Load() *Config {
	return &Config{
		DatabaseURL: required("DATABASE_URL"),
		SimURL:      required("SIM_URL"),
		Port:        getEnv("PORT", "8080"),
	}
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
