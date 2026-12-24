//! Lets the UI stop a run. A stop takes effect at the next network wait, so a tool
//! call is never cut in half and its undo record stays complete.

use std::collections::HashMap;
use std::future::Future;

use futures_util::future::{select, Either};
use once_cell::sync::Lazy;
use parking_lot::Mutex;
use tokio::sync::watch;

static RUNS: Lazy<Mutex<HashMap<String, watch::Sender<bool>>>> = Lazy::new(Default::default);

/// Registered for as long as the run is alive.
pub(crate) struct StopSignal {
    run_id: String,
    rx: watch::Receiver<bool>,
}

impl StopSignal {
    pub(crate) fn register(run_id: &str) -> Self {
        let (tx, rx) = watch::channel(false);
        RUNS.lock().insert(run_id.to_string(), tx);
        Self { run_id: run_id.to_string(), rx }
    }

    /// Waits for `fut`, or returns `None` as soon as the run is stopped.
    pub(crate) async fn or_stop<T>(&self, fut: impl Future<Output = T>) -> Option<T> {
        if *self.rx.borrow() {
            return None;
        }
        let mut rx = self.rx.clone();
        let stopped = async move {
            if rx.wait_for(|v| *v).await.is_err() {
                std::future::pending::<()>().await;
            }
        };
        match select(Box::pin(fut), Box::pin(stopped)).await {
            Either::Left((out, _)) => Some(out),
            Either::Right(_) => None,
        }
    }
}

impl Drop for StopSignal {
    fn drop(&mut self) {
        RUNS.lock().remove(&self.run_id);
    }
}

/// Asks a run to stop. Returns false if it has already finished.
pub fn stop_run(run_id: &str) -> bool {
    RUNS.lock().get(run_id).is_some_and(|tx| tx.send(true).is_ok())
}
