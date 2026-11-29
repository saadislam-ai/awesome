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
        let state = if awake { ES_CONTINUOUS | ES_SYSTEM_REQUIRED } else { ES_CONTINUOUS };
        if awake {
            std::thread::spawn(move || {
                unsafe { SetThreadExecutionState(state) };
                while AWAKE.load(std::sync::atomic::Ordering::SeqCst) {
                    std::thread::sleep(std::time::Duration::from_secs(5));
                }
                unsafe { SetThreadExecutionState(ES_CONTINUOUS) };
            });
        }
        AWAKE.store(awake, std::sync::atomic::Ordering::SeqCst);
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
        // Other systems are used for development only. Nothing to do.
        let _ = &self.helper;
        true
    }
}

#[cfg(windows)]
static AWAKE: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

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
        assert!(keep.set(true));
        assert!(keep.set(true));
        assert!(keep.set(false));
        assert!(keep.set(false));
    }
}
