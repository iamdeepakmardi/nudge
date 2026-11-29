package config

import (
	"os"

	"github.com/joho/godotenv"
)

type Config struct {
	Port              string
	DatabaseURL       string
	DodoWebhookSecret string
	DodoCheckoutURL   string
	SentryDSN         string
	SentryEnvironment string
}

func Load() Config {
	_ = godotenv.Load("../../.env", ".env.local")

	port := os.Getenv("PORT")
	if port == "" {
		port = "4002"
	}

	env := os.Getenv("SENTRY_ENVIRONMENT")
	if env == "" {
		env = "development"
	}

	return Config{
		Port:              port,
		DatabaseURL:       os.Getenv("DATABASE_URL"),
		DodoWebhookSecret: os.Getenv("DODO_WEBHOOK_SECRET"),
		DodoCheckoutURL:   os.Getenv("DODO_CHECKOUT_URL"),
		SentryDSN:         os.Getenv("SENTRY_DSN"),
		SentryEnvironment: env,
	}
}
