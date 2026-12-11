package database

import (
	"database/sql"
	"fmt"
	"log"
	"time"

	_ "github.com/lib/pq"
)

func Connect(databaseURL string) (*sql.DB, error) {
	db, err := sql.Open("postgres", databaseURL)
	if err != nil {
		return nil, err
	}

	db.SetMaxOpenConns(10)
	db.SetMaxIdleConns(5)
	db.SetConnMaxLifetime(5 * time.Minute)

	var lastErr error
	for i := range 30 {
		if lastErr = db.Ping(); lastErr == nil {
			return db, nil
		}
		log.Printf("waiting for database (attempt %d/30): %v", i+1, lastErr)
		time.Sleep(time.Second)
	}

	return nil, fmt.Errorf("database not ready after 30 attempts: %w", lastErr)
}
