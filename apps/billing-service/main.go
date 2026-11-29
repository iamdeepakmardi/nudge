package main

import (
	"database/sql"
	"log"
	"net/http"
	"time"

	"github.com/getsentry/sentry-go"
	_ "github.com/lib/pq"
	"github.com/nudge/billing-service/internal/config"
	"github.com/nudge/billing-service/internal/db"
	httpapi "github.com/nudge/billing-service/internal/http"
)

func main() {
	cfg := config.Load()

	if cfg.SentryDSN != "" {
		if err := sentry.Init(sentry.ClientOptions{
			Dsn:         cfg.SentryDSN,
			Environment: cfg.SentryEnvironment,
		}); err != nil {
			log.Printf("sentry init warning: %v", err)
		} else {
			sentry.ConfigureScope(func(scope *sentry.Scope) {
				scope.SetTag("service", "billing-service")
			})
			defer sentry.Flush(2 * time.Second)
		}
	}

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
