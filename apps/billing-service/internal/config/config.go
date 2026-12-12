package config

import (
	"os"

	"github.com/joho/godotenv"
)

type Config struct {
	Port                  string
	DatabaseURL           string
	DodoWebhookSecret     string
	DodoCheckoutURL       string
	InternalServiceSecret string
	NodeEnv               string
}

func Load() Config {
	_ = godotenv.Load("../../.env", ".env.local")

	port := os.Getenv("PORT")
	if port == "" {
		port = "4002"
	}

	return Config{
		Port:                  port,
		DatabaseURL:           os.Getenv("DATABASE_URL"),
		DodoWebhookSecret:     os.Getenv("DODO_WEBHOOK_SECRET"),
		DodoCheckoutURL:       os.Getenv("DODO_CHECKOUT_URL"),
		InternalServiceSecret: os.Getenv("INTERNAL_SERVICE_SECRET"),
		NodeEnv:               os.Getenv("NODE_ENV"),
	}
}
