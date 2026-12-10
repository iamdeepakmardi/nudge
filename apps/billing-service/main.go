package main

import (
	"database/sql"
	"log"
	"net/http"
	"time"

	_ "github.com/lib/pq"
	"github.com/nudge/billing-service/internal/config"
	"github.com/nudge/billing-service/internal/db"
	httpapi "github.com/nudge/billing-service/internal/http"
)

func main() {
	cfg := config.Load()

	var sqlDB *sql.DB
	if cfg.DatabaseURL != "" {
		var err error
		sqlDB, err = sql.Open("postgres", cfg.DatabaseURL)
		if err != nil {
			log.Printf("postgres open warning: %v", err)
		}
	}

	store := db.NewStore(sqlDB)
	handler := httpapi.NewHandler(cfg, store)

	srv := &http.Server{
		Addr:              ":" + cfg.Port,
		Handler:           handler.Routes(),
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       30 * time.Second,
		WriteTimeout:      30 * time.Second,
		IdleTimeout:       60 * time.Second,
	}
	log.Printf("Billing Service listening on http://localhost:%s", cfg.Port)
	log.Fatal(srv.ListenAndServe())
}
