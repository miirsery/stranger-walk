//! Шаринг исхода боя с боссом поверх авторизации из `auth.rs`. Снимок — не всё сохранение,
//! только то, что нужно для красивой ссылки: имена, итоговое здоровье, число ходов и лог боя.
//! Создать ссылку может только вошедший игрок, а открыть её — кто угодно: получатель ссылки
//! может быть без аккаунта вовсе.

use axum::{
    Json,
    extract::{Path, State},
};
use axum_extra::extract::CookieJar;
use serde::{Deserialize, Serialize};

use crate::{auth, error::AppError, ids::new_random_id, state::AppState};

const ID_BYTES: usize = 8;
const MAX_NAME_LEN: usize = 60;
const MAX_LOG_ENTRIES: usize = 200;
const MAX_LOG_ENTRY_LEN: usize = 200;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateShareRequest {
    boss_id: String,
    boss_name: String,
    hero_name: String,
    turn: i32,
    hero_health: i32,
    hero_max_health: i32,
    enemy_health: i32,
    enemy_max_health: i32,
    log: Vec<String>,
}

#[derive(Serialize)]
pub struct ShareIdResponse {
    id: String,
}

fn validate(body: &CreateShareRequest) -> Result<(), AppError> {
    let name_ok = |name: &str| (1..=MAX_NAME_LEN).contains(&name.chars().count());
    if !name_ok(&body.boss_name) || !name_ok(&body.hero_name) {
        return Err(AppError::BadRequest("некорректные имена в снимке боя".to_owned()));
    }
    if body.log.len() > MAX_LOG_ENTRIES || body.log.iter().any(|line| line.chars().count() > MAX_LOG_ENTRY_LEN) {
        return Err(AppError::BadRequest("лог боя слишком большой".to_owned()));
    }
    Ok(())
}

pub async fn create(
    State(state): State<AppState>,
    jar: CookieJar,
    Json(body): Json<CreateShareRequest>,
) -> Result<Json<ShareIdResponse>, AppError> {
    validate(&body)?;
    let player_id = auth::session_player_id(&state, &jar).await?;
    let id = new_random_id(ID_BYTES);

    sqlx::query(
        "INSERT INTO battle_shares
            (id, player_id, boss_id, boss_name, hero_name, turn, hero_health, hero_max_health, enemy_health, enemy_max_health, log)
         VALUES ($1, $2::uuid, $3, $4, $5, $6, $7, $8, $9, $10, $11)",
    )
    .bind(&id)
    .bind(&player_id)
    .bind(&body.boss_id)
    .bind(&body.boss_name)
    .bind(&body.hero_name)
    .bind(body.turn)
    .bind(body.hero_health)
    .bind(body.hero_max_health)
    .bind(body.enemy_health)
    .bind(body.enemy_max_health)
    .bind(&body.log)
    .execute(&state.pool)
    .await?;

    Ok(Json(ShareIdResponse { id }))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ShareResponse {
    id: String,
    boss_id: String,
    boss_name: String,
    hero_name: String,
    turn: i32,
    hero_health: i32,
    hero_max_health: i32,
    enemy_health: i32,
    enemy_max_health: i32,
    log: Vec<String>,
    shared_by: String,
    created_at: i64,
}

/// Публичный маршрут — без авторизации: ссылку открывают и без аккаунта.
pub async fn get(State(state): State<AppState>, Path(id): Path<String>) -> Result<Json<ShareResponse>, AppError> {
    #[allow(clippy::type_complexity)]
    let row: Option<(String, String, String, i32, i32, i32, i32, i32, Vec<String>, String, i64)> = sqlx::query_as(
        "SELECT bs.boss_id, bs.boss_name, bs.hero_name, bs.turn, bs.hero_health, bs.hero_max_health,
                bs.enemy_health, bs.enemy_max_health, bs.log, p.display_name,
                (extract(epoch from bs.created_at) * 1000)::bigint
         FROM battle_shares bs
         JOIN players p ON p.id = bs.player_id
         WHERE bs.id = $1",
    )
    .bind(&id)
    .fetch_optional(&state.pool)
    .await?;

    let (boss_id, boss_name, hero_name, turn, hero_health, hero_max_health, enemy_health, enemy_max_health, log, shared_by, created_at) =
        row.ok_or_else(|| AppError::NotFound("ссылка не найдена".to_owned()))?;

    Ok(Json(ShareResponse {
        id,
        boss_id,
        boss_name,
        hero_name,
        turn,
        hero_health,
        hero_max_health,
        enemy_health,
        enemy_max_health,
        log,
        shared_by,
        created_at,
    }))
}
