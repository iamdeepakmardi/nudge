package main

import (
	"database/sql"
	"log"
	"net/http"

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

	log.Printf("Billing Service listening on http://localhost:%s", cfg.Port)
	log.Fatal(http.ListenAndServe(":"+cfg.Port, handler.Routes()))
}
