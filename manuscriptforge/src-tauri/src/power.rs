//! Keeps the computer awake while an overnight run is working, and lets it
//! sleep again afterwards. The screen may still switch off: only the
//! computer itself is kept from sleeping.

use std::process::Child;
use std::sync::Mutex;

#[derive(Default)]
pub struct KeepAwake {
    helper: Mutex<Option<Child>>,
    on: Mutex<bool>,
}

impl KeepAwake {
    /// Returns true when the request could be passed to the operating system.
    pub fn set(&self, awake: bool) -> bool {
        let mut on = match self.on.lock() {
            Ok(guard) => guard,
            Err(_) => return false,
        };
        if *on == awake {
            return true;
        }
        let done = self.apply(awake);
        if done {
            *on = awake;
        }
        done
    }

    #[cfg(windows)]
    fn apply(&self, awake: bool) -> bool {
        use windows_sys::Win32::System::Power::{SetThreadExecutionState, ES_CONTINUOUS, ES_SYSTEM_REQUIRED};
        // Applies to the calling thread, so a small thread is kept alive for as long as the request stands.
        let _ = &self.helper;
        use std::sync::atomic::Ordering;
        // Each request gets a number. A helper thread stops as soon as its number is no longer the current one,
        // so switching off and on again quickly never leaves two helpers, or none.
        let turn = TURN.fetch_add(1, Ordering::SeqCst) + 1;
        if awake {
            std::thread::spawn(move || {
                unsafe { SetThreadExecutionState(ES_CONTINUOUS | ES_SYSTEM_REQUIRED) };
                while TURN.load(Ordering::SeqCst) == turn {
                    std::thread::sleep(std::time::Duration::from_millis(500));
                }
                unsafe { SetThreadExecutionState(ES_CONTINUOUS) };
            });
        }
        true
    }

    #[cfg(target_os = "macos")]
    fn apply(&self, awake: bool) -> bool {
        let mut helper = match self.helper.lock() {
            Ok(guard) => guard,
            Err(_) => return false,
        };
        if let Some(mut child) = helper.take() {
            let _ = child.kill();
            let _ = child.wait();
        }
        if awake {
            // "caffeinate" ships with macOS. It ends by itself if this app goes away.
            match std::process::Command::new("/usr/bin/caffeinate").args(["-i", "-w", &std::process::id().to_string()]).spawn() {
                Ok(child) => *helper = Some(child),
                Err(_) => return false,
            }
        }
        true
    }

    #[cfg(not(any(windows, target_os = "macos")))]
    fn apply(&self, _awake: bool) -> bool {
        // Other systems are used for development only. Nothing is done, and the caller is told so.
        let _ = &self.helper;
        false
    }
}

#[cfg(windows)]
static TURN: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

impl Drop for KeepAwake {
    fn drop(&mut self) {
        self.set(false);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn can_be_switched_on_and_off_repeatedly() {
        let keep = KeepAwake::default();
        // Windows and macOS can hold off sleep. Elsewhere the request is declined, and that is reported.
        let supported = cfg!(any(windows, target_os = "macos"));
        assert_eq!(keep.set(true), supported);
        assert_eq!(keep.set(true), supported);
        assert!(keep.set(false));
        assert!(keep.set(false));
    }
}
