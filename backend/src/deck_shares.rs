//! Шаринг колоды поверх авторизации из `auth.rs` — снимок карт в активной колоде на момент
//! нажатия, не весь инвентарь и не сохранение. Карты — просто список id, без сопоставления
//! с данными карт: страница получает тексты и арт тем же способом, что обычная игра, —
//! из клиентского контента, а не от бэкенда.

use axum::{
    Json,
    extract::{Path, State},
};
use axum_extra::extract::CookieJar;
use serde::{Deserialize, Serialize};

use crate::{auth, error::AppError, ids::new_random_id, state::AppState};

const ID_BYTES: usize = 8;
const MAX_NAME_LEN: usize = 60;
/// С запасом сверх текущего лимита колоды (`DeckRules.maxSize` в контенте) — не завязываемся
/// на него жёстко, он может подрасти вместе с контентом.
const MAX_CARDS: usize = 60;
const MAX_CARD_ID_LEN: usize = 60;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateDeckShareRequest {
    hero_name: String,
    cards: Vec<String>,
}

#[derive(Serialize)]
pub struct DeckShareIdResponse {
    id: String,
}

fn validate(body: &CreateDeckShareRequest) -> Result<(), AppError> {
    if !(1..=MAX_NAME_LEN).contains(&body.hero_name.chars().count()) {
        return Err(AppError::BadRequest("некорректное имя героя в снимке колоды".to_owned()));
    }
    if body.cards.is_empty() || body.cards.len() > MAX_CARDS {
        return Err(AppError::BadRequest("некорректное число карт в колоде".to_owned()));
    }
    let card_id_ok =
        |id: &str| (1..=MAX_CARD_ID_LEN).contains(&id.len()) && id.bytes().all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit() || byte == b'_');
    if body.cards.iter().any(|id| !card_id_ok(id)) {
        return Err(AppError::BadRequest("некорректный id карты в колоде".to_owned()));
    }
    Ok(())
}

pub async fn create(
    State(state): State<AppState>,
    jar: CookieJar,
    Json(body): Json<CreateDeckShareRequest>,
) -> Result<Json<DeckShareIdResponse>, AppError> {
    validate(&body)?;
    let player_id = auth::session_player_id(&state, &jar).await?;
    let id = new_random_id(ID_BYTES);

    sqlx::query("INSERT INTO deck_shares (id, player_id, hero_name, cards) VALUES ($1, $2::uuid, $3, $4)")
        .bind(&id)
        .bind(&player_id)
        .bind(&body.hero_name)
        .bind(&body.cards)
        .execute(&state.pool)
        .await?;

    Ok(Json(DeckShareIdResponse { id }))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeckShareResponse {
    id: String,
    hero_name: String,
    cards: Vec<String>,
    shared_by: String,
    created_at: i64,
}

/// Публичный маршрут — без авторизации: ссылку открывают и без аккаунта.
pub async fn get(State(state): State<AppState>, Path(id): Path<String>) -> Result<Json<DeckShareResponse>, AppError> {
    let row: Option<(String, Vec<String>, String, i64)> = sqlx::query_as(
        "SELECT ds.hero_name, ds.cards, p.display_name, (extract(epoch from ds.created_at) * 1000)::bigint
         FROM deck_shares ds
         JOIN players p ON p.id = ds.player_id
         WHERE ds.id = $1",
    )
    .bind(&id)
    .fetch_optional(&state.pool)
    .await?;

    let (hero_name, cards, shared_by, created_at) = row.ok_or_else(|| AppError::NotFound("ссылка не найдена".to_owned()))?;

    Ok(Json(DeckShareResponse { id, hero_name, cards, shared_by, created_at }))
}
