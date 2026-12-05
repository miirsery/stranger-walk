//! Рекорды мини-игр и список «друзей» поверх авторизации из `auth.rs`. Счёт мини-игры —
//! всегда «чем меньше, тем лучше» (см. `minigameScore` на фронтенде), поэтому запись лучшего
//! результата берёт минимум между уже сохранённым и новым, а не последнее присланное значение.
//! Список друзей — однонаправленный («кого я сам добавил»), без запроса подтверждения: так
//! обходится вся инфраструктура уведомлений, которой в проекте пока нет.

use axum::{
    Json,
    extract::{Path, Query, State},
    http::StatusCode,
};
use axum_extra::extract::CookieJar;
use serde::{Deserialize, Serialize};

use crate::{auth, error::AppError, state::AppState};

const LEADERBOARD_LIMIT: i64 = 50;

fn validate_minigame_id(id: &str) -> Result<(), AppError> {
    let valid = (1..=40).contains(&id.len()) && id.bytes().all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit() || byte == b'_');
    if valid {
        Ok(())
    } else {
        Err(AppError::BadRequest("некорректный id мини-игры".to_owned()))
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PutScoreRequest {
    score: i64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScoreResponse {
    score: i64,
    achieved_at: i64,
}

/// Отправляет результат попытки; в базе остаётся только лучший (наименьший) счёт игрока.
pub async fn put_score(
    State(state): State<AppState>,
    jar: CookieJar,
    Path(minigame_id): Path<String>,
    Json(body): Json<PutScoreRequest>,
) -> Result<Json<ScoreResponse>, AppError> {
    validate_minigame_id(&minigame_id)?;
    if body.score < 0 {
        return Err(AppError::BadRequest("результат не может быть отрицательным".to_owned()));
    }
    let player_id = auth::session_player_id(&state, &jar).await?;

    let (score, achieved_at): (i64, i64) = sqlx::query_as(
        "INSERT INTO minigame_scores (player_id, minigame_id, score)
         VALUES ($1::uuid, $2, $3)
         ON CONFLICT (player_id, minigame_id) DO UPDATE
           SET score = LEAST(minigame_scores.score, excluded.score),
               achieved_at = CASE
                 WHEN excluded.score < minigame_scores.score THEN excluded.achieved_at
                 ELSE minigame_scores.achieved_at
               END
         RETURNING score, (extract(epoch from achieved_at) * 1000)::bigint",
    )
    .bind(&player_id)
    .bind(&minigame_id)
    .bind(body.score)
    .fetch_one(&state.pool)
    .await?;

    Ok(Json(ScoreResponse { score, achieved_at }))
}

#[derive(Deserialize)]
pub struct LeaderboardQuery {
    scope: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LeaderboardEntry {
    username: String,
    display_name: String,
    score: i64,
    achieved_at: i64,
    is_you: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LeaderboardResponse {
    entries: Vec<LeaderboardEntry>,
    /// Место игрока среди всех (или среди друзей — в зависимости от `scope`) по этой мини-игре;
    /// `null`, если он сам ещё не прислал результат.
    your_rank: Option<i64>,
}

/// Таблица рекордов мини-игры: `scope=friends` — только игрок и те, кого он сам добавил в друзья.
pub async fn leaderboard(
    State(state): State<AppState>,
    jar: CookieJar,
    Path(minigame_id): Path<String>,
    Query(query): Query<LeaderboardQuery>,
) -> Result<Json<LeaderboardResponse>, AppError> {
    validate_minigame_id(&minigame_id)?;
    let player_id = auth::session_player_id(&state, &jar).await?;
    let friends_only = query.scope.as_deref() == Some("friends");

    let rows: Vec<(String, String, i64, i64, bool)> = if friends_only {
        sqlx::query_as(
            "SELECT p.username, p.display_name, s.score, (extract(epoch from s.achieved_at) * 1000)::bigint, p.id::text = $1
             FROM minigame_scores s
             JOIN players p ON p.id = s.player_id
             WHERE s.minigame_id = $2
               AND (s.player_id = $1::uuid OR s.player_id IN (SELECT friend_id FROM friendships WHERE player_id = $1::uuid))
             ORDER BY s.score ASC
             LIMIT $3",
        )
        .bind(&player_id)
        .bind(&minigame_id)
        .bind(LEADERBOARD_LIMIT)
        .fetch_all(&state.pool)
        .await?
    } else {
        sqlx::query_as(
            "SELECT p.username, p.display_name, s.score, (extract(epoch from s.achieved_at) * 1000)::bigint, p.id::text = $1
             FROM minigame_scores s
             JOIN players p ON p.id = s.player_id
             WHERE s.minigame_id = $2
             ORDER BY s.score ASC
             LIMIT $3",
        )
        .bind(&player_id)
        .bind(&minigame_id)
        .bind(LEADERBOARD_LIMIT)
        .fetch_all(&state.pool)
        .await?
    };

    let entries = rows
        .into_iter()
        .map(|(username, display_name, score, achieved_at, is_you)| LeaderboardEntry { username, display_name, score, achieved_at, is_you })
        .collect();

    // Отдельный запрос: место в рейтинге нужно и тогда, когда игрок не попал в первые LEADERBOARD_LIMIT строк.
    let your_rank: Option<i64> = if friends_only {
        sqlx::query_scalar(
            "SELECT (SELECT count(*) FROM minigame_scores
                      WHERE minigame_id = $2 AND score < mine.score
                        AND (player_id = $1::uuid OR player_id IN (SELECT friend_id FROM friendships WHERE player_id = $1::uuid))) + 1
             FROM minigame_scores mine WHERE mine.player_id = $1::uuid AND mine.minigame_id = $2",
        )
        .bind(&player_id)
        .bind(&minigame_id)
        .fetch_optional(&state.pool)
        .await?
    } else {
        sqlx::query_scalar(
            "SELECT (SELECT count(*) FROM minigame_scores WHERE minigame_id = $2 AND score < mine.score) + 1
             FROM minigame_scores mine WHERE mine.player_id = $1::uuid AND mine.minigame_id = $2",
        )
        .bind(&player_id)
        .bind(&minigame_id)
        .fetch_optional(&state.pool)
        .await?
    };

    Ok(Json(LeaderboardResponse { entries, your_rank }))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FriendResponse {
    username: String,
    display_name: String,
}

#[derive(Deserialize)]
pub struct AddFriendRequest {
    username: String,
}

pub async fn list_friends(State(state): State<AppState>, jar: CookieJar) -> Result<Json<Vec<FriendResponse>>, AppError> {
    let player_id = auth::session_player_id(&state, &jar).await?;
    let rows: Vec<(String, String)> = sqlx::query_as(
        "SELECT p.username, p.display_name FROM friendships f
         JOIN players p ON p.id = f.friend_id
         WHERE f.player_id = $1::uuid
         ORDER BY p.username",
    )
    .bind(&player_id)
    .fetch_all(&state.pool)
    .await?;
    Ok(Json(rows.into_iter().map(|(username, display_name)| FriendResponse { username, display_name }).collect()))
}

pub async fn add_friend(
    State(state): State<AppState>,
    jar: CookieJar,
    Json(body): Json<AddFriendRequest>,
) -> Result<Json<FriendResponse>, AppError> {
    let player_id = auth::session_player_id(&state, &jar).await?;

    let row: Option<(String, String)> = sqlx::query_as("SELECT id::text, display_name FROM players WHERE username = $1")
        .bind(&body.username)
        .fetch_optional(&state.pool)
        .await?;
    let (friend_id, display_name) = row.ok_or_else(|| AppError::NotFound("игрок с таким именем для входа не найден".to_owned()))?;

    if friend_id == player_id {
        return Err(AppError::BadRequest("нельзя добавить себя в друзья".to_owned()));
    }

    sqlx::query(
        "INSERT INTO friendships (player_id, friend_id) VALUES ($1::uuid, $2::uuid)
         ON CONFLICT (player_id, friend_id) DO NOTHING",
    )
    .bind(&player_id)
    .bind(&friend_id)
    .execute(&state.pool)
    .await?;

    Ok(Json(FriendResponse { username: body.username, display_name }))
}

pub async fn remove_friend(State(state): State<AppState>, jar: CookieJar, Path(username): Path<String>) -> Result<StatusCode, AppError> {
    let player_id = auth::session_player_id(&state, &jar).await?;
    sqlx::query(
        "DELETE FROM friendships WHERE player_id = $1::uuid
           AND friend_id = (SELECT id FROM players WHERE username = $2)",
    )
    .bind(&player_id)
    .bind(&username)
    .execute(&state.pool)
    .await?;
    Ok(StatusCode::NO_CONTENT)
}
