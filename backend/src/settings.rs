//! Облачная синхронизация настроек поверх авторизации из `auth.rs` — не весь `StoredSettings`
//! фронтенда, только то, что игрок явно выставляет под себя (управление, контрастность,
//! скорость текста): громкость и сенсорное управление остаются только в этом браузере.
//! Один слот на игрока (не несколько, как у сохранений), та же оптимистическая блокировка
//! по ревизии — конфликт решает игрок, сервер не выбирает сам (см. `saves.rs`).

use axum::{Json, extract::State};
use axum_extra::extract::CookieJar;
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::{auth, error::AppError, state::AppState};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SettingsResponse {
    data: Value,
    revision: i64,
    updated_at: i64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PutSettingsRequest {
    data: Value,
    /// Последняя ревизия, которую клиент видел; `null`, если ещё ни разу не синхронизировался.
    known_revision: Option<i64>,
}

pub async fn get(State(state): State<AppState>, jar: CookieJar) -> Result<Json<SettingsResponse>, AppError> {
    let player_id = auth::session_player_id(&state, &jar).await?;
    let row: Option<(Value, i64, i64)> = sqlx::query_as(
        "SELECT data, revision, (extract(epoch from updated_at) * 1000)::bigint
         FROM player_settings WHERE player_id = $1::uuid",
    )
    .bind(&player_id)
    .fetch_optional(&state.pool)
    .await?;

    let (data, revision, updated_at) = row.ok_or_else(|| AppError::NotFound("настройки ещё не синхронизировались".to_owned()))?;
    Ok(Json(SettingsResponse { data, revision, updated_at }))
}

pub async fn put(
    State(state): State<AppState>,
    jar: CookieJar,
    Json(body): Json<PutSettingsRequest>,
) -> Result<Json<SettingsResponse>, AppError> {
    let player_id = auth::session_player_id(&state, &jar).await?;

    // Блокируем строку на всё время решения — та же причина, что в saves::put.
    let mut tx = state.pool.begin().await?;
    let existing: Option<(i64,)> = sqlx::query_as("SELECT revision FROM player_settings WHERE player_id = $1::uuid FOR UPDATE")
        .bind(&player_id)
        .fetch_optional(&mut *tx)
        .await?;

    let Some((current_revision,)) = existing else {
        if body.known_revision.is_some() {
            return Err(AppError::BadRequest("в облаке нет настроек, но клиент ждал уже синхронизированную ревизию".to_owned()));
        }
        let (revision, updated_at): (i64, i64) = sqlx::query_as(
            "INSERT INTO player_settings (player_id, data) VALUES ($1::uuid, $2::jsonb)
             RETURNING revision, (extract(epoch from updated_at) * 1000)::bigint",
        )
        .bind(&player_id)
        .bind(&body.data)
        .fetch_one(&mut *tx)
        .await?;
        tx.commit().await?;
        return Ok(Json(SettingsResponse { data: body.data, revision, updated_at }));
    };

    if body.known_revision != Some(current_revision) {
        // Конфликт: настройки изменили с другого устройства после последней синхронизации этого.
        let (data, updated_at): (Value, i64) = sqlx::query_as(
            "SELECT data, (extract(epoch from updated_at) * 1000)::bigint FROM player_settings WHERE player_id = $1::uuid",
        )
        .bind(&player_id)
        .fetch_one(&mut *tx)
        .await?;
        return Err(AppError::SettingsConflict(Box::new(SettingsResponse { data, revision: current_revision, updated_at })));
    }

    let (revision, updated_at): (i64, i64) = sqlx::query_as(
        "UPDATE player_settings SET data = $2::jsonb, revision = revision + 1, updated_at = now()
         WHERE player_id = $1::uuid
         RETURNING revision, (extract(epoch from updated_at) * 1000)::bigint",
    )
    .bind(&player_id)
    .bind(&body.data)
    .fetch_one(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(Json(SettingsResponse { data: body.data, revision, updated_at }))
}
