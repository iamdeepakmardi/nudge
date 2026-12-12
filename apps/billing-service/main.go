package main

import (
	"database/sql"
	"log"
	"net/http"
	"net/url"
	"time"

	_ "github.com/lib/pq"
	"github.com/motivecho/billing-service/internal/config"
	"github.com/motivecho/billing-service/internal/db"
	httpapi "github.com/motivecho/billing-service/internal/http"
)

func sanitizePostgresDSN(raw string) string {
	u, err := url.Parse(raw)
	if err != nil {
		return raw
	}
	q := u.Query()
	for _, k := range []string{"pgbouncer", "connection_limit", "pool_timeout", "schema"} {
		q.Del(k)
	}
	u.RawQuery = q.Encode()
	return u.String()
}

func main() {
	cfg := config.Load()

	var sqlDB *sql.DB
	if cfg.DatabaseURL != "" {
		var err error
		sqlDB, err = sql.Open("postgres", sanitizePostgresDSN(cfg.DatabaseURL))
		if err != nil {
			log.Printf("postgres open warning: %v", err)
		} else {
			sqlDB.SetMaxOpenConns(10)
			sqlDB.SetMaxIdleConns(5)
			sqlDB.SetConnMaxLifetime(5 * time.Minute)
			if err := sqlDB.Ping(); err != nil {
				log.Printf("postgres ping warning: %v", err)
			}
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
