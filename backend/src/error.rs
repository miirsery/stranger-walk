use axum::{Json, http::StatusCode, response::IntoResponse};
use serde::Serialize;

use crate::{saves::SaveResponse, settings::SettingsResponse};

/// Единая ошибка обработчиков: конвертируется в JSON-ответ с нужным статусом.
pub enum AppError {
    BadRequest(String),
    Unauthorized,
    NotFound(String),
    Conflict(String),
    /// 409 на запись сохранения: тело — актуальная версия из облака, чтобы клиент мог
    /// предложить выбор игроку без отдельного GET-запроса.
    SaveConflict(Box<SaveResponse>),
    /// То же самое для настроек (см. `settings.rs`).
    SettingsConflict(Box<SettingsResponse>),
    Internal(anyhow::Error),
}

#[derive(Serialize)]
struct ErrorBody {
    error: String,
}

impl IntoResponse for AppError {
    fn into_response(self) -> axum::response::Response {
        match self {
            Self::SaveConflict(save) => (StatusCode::CONFLICT, Json(save)).into_response(),
            Self::SettingsConflict(settings) => (StatusCode::CONFLICT, Json(settings)).into_response(),
            Self::BadRequest(message) => (StatusCode::BAD_REQUEST, Json(ErrorBody { error: message })).into_response(),
            Self::Unauthorized => {
                (StatusCode::UNAUTHORIZED, Json(ErrorBody { error: "нужно войти в аккаунт".to_owned() })).into_response()
            }
            Self::NotFound(message) => (StatusCode::NOT_FOUND, Json(ErrorBody { error: message })).into_response(),
            Self::Conflict(message) => (StatusCode::CONFLICT, Json(ErrorBody { error: message })).into_response(),
            Self::Internal(error) => {
                tracing::error!(?error, "внутренняя ошибка обработчика");
                (StatusCode::INTERNAL_SERVER_ERROR, Json(ErrorBody { error: "внутренняя ошибка сервера".to_owned() }))
                    .into_response()
            }
        }
    }
}

impl From<anyhow::Error> for AppError {
    fn from(error: anyhow::Error) -> Self {
        Self::Internal(error)
    }
}

impl From<sqlx::Error> for AppError {
    fn from(error: sqlx::Error) -> Self {
        Self::Internal(error.into())
    }
}
