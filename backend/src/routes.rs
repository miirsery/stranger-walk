use axum::{Json, Router, extract::State, http::StatusCode, routing::{get, post, put}};
use serde::Serialize;
use tower_http::{cors::CorsLayer, trace::TraceLayer};

use crate::{auth, deck_shares, leaderboard, saves, settings, shares, state::AppState};

pub fn router(state: AppState) -> Router {
    let api = Router::new()
        .route("/health", get(health))
        .route("/auth/register", post(auth::register))
        .route("/auth/login", post(auth::login))
        .route("/auth/logout", post(auth::logout))
        .route("/auth/me", get(auth::me))
        .route("/saves", get(saves::list))
        .route("/saves/{slot}", get(saves::get).put(saves::put).delete(saves::delete))
        .route("/settings", get(settings::get).put(settings::put))
        .route("/friends", get(leaderboard::list_friends).post(leaderboard::add_friend))
        .route("/friends/{username}", axum::routing::delete(leaderboard::remove_friend))
        .route("/minigames/{id}/score", put(leaderboard::put_score))
        .route("/minigames/{id}/leaderboard", get(leaderboard::leaderboard))
        .route("/shares", post(shares::create))
        .route("/shares/{id}", get(shares::get))
        .route("/deck-shares", post(deck_shares::create))
        .route("/deck-shares/{id}", get(deck_shares::get));

    Router::new()
        .nest("/api/v1", api)
        .layer(TraceLayer::new_for_http())
        // Для локальной разработки. Перед публикацией ограничить список источников.
        .layer(CorsLayer::permissive())
        .with_state(state)
}

#[derive(Serialize)]
struct Health {
    status: &'static str,
    database: &'static str,
    version: &'static str,
}

/// Проверка живости: сервис отвечает и база доступна.
async fn health(State(state): State<AppState>) -> (StatusCode, Json<Health>) {
    let database_ok = sqlx::query("SELECT 1").execute(&state.pool).await.is_ok();
    let (code, status, database) = if database_ok {
        (StatusCode::OK, "ok", "up")
    } else {
        (StatusCode::SERVICE_UNAVAILABLE, "degraded", "down")
    };
    (code, Json(Health { status, database, version: env!("CARGO_PKG_VERSION") }))
}
