use crate::infra::storage::StorageError;
use serde::Serialize;
use std::fmt;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BaseErrorCode {
    NoWorkspace,
    NotFound,
    InvalidInput,
    Io,
    Db,
    Task,
}

pub trait ErrorCode: Copy + fmt::Debug {
    fn as_str(self) -> &'static str;
    fn base(self) -> Option<BaseErrorCode>;
    fn from_base(code: BaseErrorCode) -> Self;
}

macro_rules! error_codes {
    ($vis:vis enum $name:ident { $($variant:ident => $text:literal),* $(,)? }) => {
        #[derive(Debug, Clone, Copy, PartialEq, Eq)]
        $vis enum $name {
            NoWorkspace,
            NotFound,
            InvalidInput,
            $($variant,)*
            Io,
            Db,
            Task,
        }

        impl $name {
            pub fn as_str(self) -> &'static str {
                match self {
                    Self::NoWorkspace => "no_workspace",
                    Self::NotFound => "not_found",
                    Self::InvalidInput => "invalid_input",
                    $(Self::$variant => $text,)*
                    Self::Io => "io",
                    Self::Db => "db",
                    Self::Task => "task",
                }
            }
        }

        impl $crate::models::error::ErrorCode for $name {
            fn as_str(self) -> &'static str {
                $name::as_str(self)
            }

            fn base(self) -> Option<$crate::models::error::BaseErrorCode> {
                use $crate::models::error::BaseErrorCode;
                match self {
                    Self::NoWorkspace => Some(BaseErrorCode::NoWorkspace),
                    Self::NotFound => Some(BaseErrorCode::NotFound),
                    Self::InvalidInput => Some(BaseErrorCode::InvalidInput),
                    Self::Io => Some(BaseErrorCode::Io),
                    Self::Db => Some(BaseErrorCode::Db),
                    Self::Task => Some(BaseErrorCode::Task),
                    #[allow(unreachable_patterns)]
                    _ => None,
                }
            }

            fn from_base(code: $crate::models::error::BaseErrorCode) -> Self {
                use $crate::models::error::BaseErrorCode;
                match code {
                    BaseErrorCode::NoWorkspace => Self::NoWorkspace,
                    BaseErrorCode::NotFound => Self::NotFound,
                    BaseErrorCode::InvalidInput => Self::InvalidInput,
                    BaseErrorCode::Io => Self::Io,
                    BaseErrorCode::Db => Self::Db,
                    BaseErrorCode::Task => Self::Task,
                }
            }
        }

        impl serde::Serialize for $name {
            fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
                serializer.serialize_str(self.as_str())
            }
        }
    };
}

pub(crate) use error_codes;

error_codes! {
    pub enum AppErrorCode {
        BackendFailed => "backend_failed",
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Error<C> {
    pub code: C,
    pub detail: String,
}

pub type AppError = Error<AppErrorCode>;
pub type AppResult<T> = Result<T, AppError>;

impl<C: ErrorCode> Error<C> {
    pub fn new(code: C, detail: impl Into<String>) -> Self {
        Self {
            code,
            detail: detail.into(),
        }
    }

    pub fn from_base(code: BaseErrorCode, detail: impl Into<String>) -> Self {
        Self::new(C::from_base(code), detail)
    }

    pub fn invalid(detail: impl Into<String>) -> Self {
        Self::from_base(BaseErrorCode::InvalidInput, detail)
    }

    pub fn not_found(detail: impl Into<String>) -> Self {
        Self::from_base(BaseErrorCode::NotFound, detail)
    }

    pub fn recode<D: ErrorCode>(self, fallback: BaseErrorCode) -> Error<D> {
        let code = self.code.base().unwrap_or(fallback);
        Error::from_base(code, self.detail)
    }
}

impl<C: ErrorCode> fmt::Display for Error<C> {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{} ({})", self.detail, self.code.as_str())
    }
}

impl<C: ErrorCode> std::error::Error for Error<C> {}

impl<C: ErrorCode> From<std::io::Error> for Error<C> {
    fn from(source: std::io::Error) -> Self {
        Self::from_base(BaseErrorCode::Io, source.to_string())
    }
}

impl<C: ErrorCode> From<rusqlite::Error> for Error<C> {
    fn from(source: rusqlite::Error) -> Self {
        Self::from_base(BaseErrorCode::Db, source.to_string())
    }
}

impl<C: ErrorCode> From<StorageError> for Error<C> {
    fn from(source: StorageError) -> Self {
        match source {
            StorageError::Io(error) => Self::from_base(BaseErrorCode::Io, error.to_string()),
            other => Self::from_base(BaseErrorCode::Db, other.to_string()),
        }
    }
}
