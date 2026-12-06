CREATE TABLE IF NOT EXISTS assistant_usage_days (
    usage_day DATE PRIMARY KEY
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS assistant_model_calls (
    id CHAR(36) PRIMARY KEY,
    usage_day DATE NOT NULL,
    account_id VARCHAR(32) NOT NULL,
    route VARCHAR(16) NOT NULL,
    provider VARCHAR(16) NOT NULL,
    model VARCHAR(100) NOT NULL,
    outcome ENUM('pending','received','unknown') NOT NULL DEFAULT 'pending',
    provider_response_id VARCHAR(160),
    provider_http_status SMALLINT UNSIGNED,
    prompt_tokens INT UNSIGNED,
    completion_tokens INT UNSIGNED,
    cached_prompt_tokens INT UNSIGNED,
    created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    finished_at TIMESTAMP(3),
    KEY calls_by_day_owner (usage_day, account_id)
) ENGINE=InnoDB;
