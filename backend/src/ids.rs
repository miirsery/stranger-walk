//! Случайные неугадываемые id для публичных ссылок (`shares`, `deck_shares`...).

use rand::RngExt;

/// `bytes` случайных байт, представленных как hex-строка — короче UUID, но непредсказуемо.
pub fn new_random_id(bytes: usize) -> String {
    let mut buf = vec![0u8; bytes];
    rand::rng().fill(&mut buf[..]);
    buf.iter().map(|byte| format!("{byte:02x}")).collect()
}
