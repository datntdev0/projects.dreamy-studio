use crate::models::error::BaseErrorCode;
use crate::models::error::Error;
use crate::models::error::ErrorCode;
use tauri::async_runtime::spawn_blocking;

pub async fn run_blocking_with<C, T, E, F>(
    context: C,
    failure: fn(tauri::Error) -> E,
    job: F,
) -> Result<T, E>
where
    C: Send + 'static,
    T: Send + 'static,
    E: Send + 'static,
    F: FnOnce(&C) -> Result<T, E> + Send + 'static,
{
    match spawn_blocking(move || job(&context)).await {
        Ok(result) => result,
        Err(error) => Err(failure(error)),
    }
}

pub fn task_failure<C: ErrorCode>(error: tauri::Error) -> Error<C> {
    Error::from_base(BaseErrorCode::Task, error.to_string())
}
