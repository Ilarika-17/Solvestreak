(function () {
    var root = document.documentElement;
    var storageKey = "solvestreak-theme";
    var loading = document.getElementById("loading-overlay");
    var loadingText = document.getElementById("loading-text");

    // Saves a theme/palette change to THIS signed-in account (see
    // /settings/theme in auth.py), so switching which Google account is
    // signed in no longer carries one person's choice over to another's --
    // each account keeps its own. Fire-and-forget: the DOM attribute is
    // already updated synchronously below for instant feedback, this just
    // persists it server-side in the background. Silently does nothing if
    // nobody's signed in (e.g. this ever ran on login.html) -- the route
    // requires a session and a failed/401 fetch here isn't worth surfacing.
    function persistToAccount(payload) {
        try {
            fetch("/settings/theme", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(payload),
                keepalive: true,
            }).catch(function () {});
        } catch (e) {}
    }

    function currentTheme() {
        return root.getAttribute("data-theme") || "light";
    }

    function setTheme(next) {
        root.setAttribute("data-theme", next);
        try {
            localStorage.setItem(storageKey, next);
        } catch (e) {}
        persistToAccount({ theme: next });
        updateToggles();
        if (window.lucide) window.lucide.createIcons();
    }

    function updateToggles() {
        var dark = currentTheme() === "dark";
        document.querySelectorAll("[data-theme-toggle]").forEach(function (btn) {
            btn.setAttribute("aria-pressed", dark ? "true" : "false");
        });
    }

    document.querySelectorAll("[data-theme-toggle]").forEach(function (btn) {
        btn.addEventListener("click", function () {
            setTheme(currentTheme() === "dark" ? "light" : "dark");
        });
    });
    updateToggles();

    // ---- Colour theme picker (Settings) ----
    // A second, independent axis from light/dark above: which palette's
    // tokens are active (see the [data-palette="..."] blocks in style.css).
    // "classic" means no override -- the original, unnamed-in-CSS theme,
    // labeled "Liquid Rosé" wherever it's shown in the UI -- so it's applied
    // by removing the attribute entirely rather than setting it to
    // "classic", keeping it a true no-op.
    var paletteStorageKey = "solvestreak-palette";

    function currentPalette() {
        return root.getAttribute("data-palette") || "classic";
    }

    function setPalette(next) {
        if (next && next !== "classic") {
            root.setAttribute("data-palette", next);
        } else {
            root.removeAttribute("data-palette");
            next = "classic";
        }
        try {
            localStorage.setItem(paletteStorageKey, next);
        } catch (e) {}
        persistToAccount({ palette: next });
        updatePaletteSwatches();
    }

    function updatePaletteSwatches() {
        var active = currentPalette();
        document.querySelectorAll("[data-palette-option]").forEach(function (btn) {
            var isActive = btn.getAttribute("data-palette-option") === active;
            btn.setAttribute("aria-pressed", isActive ? "true" : "false");
        });
    }

    document.querySelectorAll("[data-palette-option]").forEach(function (btn) {
        btn.addEventListener("click", function () {
            setPalette(btn.getAttribute("data-palette-option"));
        });
    });
    updatePaletteSwatches();

    // ---- Interface Effects (Settings) ----
    // Three on/off switches for the ambient hover glow, cursor-tilt and
    // hover-ripple shared by dock items, cards and buttons app-wide (see
    // style.css's :root[data-fx-glow="off"] rules and the tiltEnabled()/
    // rippleEnabled() checks further down in this file), plus two sliders
    // fine-tuning the ripple's brightness and size. Same account-backed,
    // fire-and-forget persistence pattern as theme/palette above (POST
    // /settings/effects -- see update_fx_settings in auth.py). The DOM is
    // updated synchronously first so toggling/dragging feels instant; the
    // server write happens in the background right after.
    function persistEffects(payload) {
        try {
            fetch("/settings/effects", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(payload),
                keepalive: true,
            }).catch(function () {});
        } catch (e) {}
    }

    document.querySelectorAll("[data-fx-toggle]").forEach(function (btn) {
        var name = btn.getAttribute("data-fx-toggle"); // "glow" | "tilt" | "ripple"
        btn.addEventListener("click", function () {
            var on = root.getAttribute("data-fx-" + name) === "off"; // flipping
            root.setAttribute("data-fx-" + name, on ? "on" : "off");
            btn.classList.toggle("is-active", on);
            btn.setAttribute("aria-checked", on ? "true" : "false");
            var label = btn.querySelector("[data-fx-toggle-label]");
            if (label) label.textContent = on ? "ON" : "OFF";
            var payload = {};
            payload["fx_" + name] = on ? "on" : "off";
            persistEffects(payload);
        });
    });

    document.querySelectorAll("[data-fx-slider]").forEach(function (input) {
        var name = input.getAttribute("data-fx-slider"); // "brightness" | "size"
        var cssVar = "--fx-ripple-" + name;
        var field = "fx_ripple_" + name;
        var valueEl = document.querySelector('[data-fx-slider-value="' + name + '"]');

        input.addEventListener("input", function () {
            root.style.setProperty(cssVar, input.value);
            if (valueEl) valueEl.textContent = input.value + "%";
        });
        // Persisted on "change" (pointer-up / release), not every "input"
        // tick while dragging -- the live preview above already updates
        // instantly on every tick, no reason to fire a request per pixel.
        input.addEventListener("change", function () {
            var payload = {};
            payload[field] = parseInt(input.value, 10);
            persistEffects(payload);
        });
    });

    // Cursor Glow's own brightness/size sliders -- separate data attribute
    // (data-fx-glow-slider, not data-fx-slider) so this loop can't collide
    // with the ripple sliders' --fx-ripple-*/fx_ripple_* naming above.
    document.querySelectorAll("[data-fx-glow-slider]").forEach(function (input) {
        var name = input.getAttribute("data-fx-glow-slider"); // "brightness" | "size"
        var cssVar = "--fx-glow-" + name;
        var field = "fx_glow_" + name;
        var valueEl = document.querySelector('[data-fx-glow-slider-value="' + name + '"]');

        input.addEventListener("input", function () {
            root.style.setProperty(cssVar, input.value);
            if (valueEl) valueEl.textContent = input.value + "%";
        });
        input.addEventListener("change", function () {
            var payload = {};
            payload[field] = parseInt(input.value, 10);
            persistEffects(payload);
        });
    });

    // ---- Command Centre hero: time-of-day greeting ----
    // Computed client-side (not on the server) so it matches the viewer's
    // own clock rather than the server's time zone.
    var greetingEl = document.querySelector("[data-greeting]");
    if (greetingEl) {
        var hour = new Date().getHours();
        var greeting = hour < 5 ? "Still up" : hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
        greetingEl.textContent = greeting;
    }

    var accountTrigger = document.getElementById("account-trigger");
    var accountMenu = document.getElementById("account-menu");

    function closeAccountMenu() {
        if (!accountMenu || !accountTrigger) return;
        accountMenu.hidden = true;
        accountTrigger.setAttribute("aria-expanded", "false");
    }

    function openAccountMenu() {
        if (!accountMenu || !accountTrigger) return;
        accountMenu.hidden = false;
        accountTrigger.setAttribute("aria-expanded", "true");
    }

    if (accountTrigger && accountMenu) {
        accountTrigger.addEventListener("click", function (event) {
            event.stopPropagation();
            if (accountMenu.hidden) {
                openAccountMenu();
            } else {
                closeAccountMenu();
            }
        });

        document.addEventListener("click", function (event) {
            if (accountMenu.hidden) return;
            if (accountMenu.contains(event.target) || accountTrigger.contains(event.target)) return;
            closeAccountMenu();
        });

        document.addEventListener("keydown", function (event) {
            if (event.key === "Escape") closeAccountMenu();
        });
    }

    // ---- Feedback / suggestions popup (topbar icon -- every page, no-op when signed out) ----
    var feedbackBtn = document.getElementById("feedback-btn");
    var feedbackOverlay = document.getElementById("feedback-overlay");
    if (feedbackBtn && feedbackOverlay) {
        var feedbackClose = document.getElementById("feedback-close");
        var feedbackMessage = document.getElementById("feedback-message");
        var feedbackSubmit = document.getElementById("feedback-submit");
        var feedbackError = document.getElementById("feedback-error");
        var feedbackSuccess = document.getElementById("feedback-success");
        var feedbackHistoryToggle = document.getElementById("feedback-toggle-history");
        var feedbackHistoryLabel = document.getElementById("feedback-history-toggle-label");
        var feedbackHistory = document.getElementById("feedback-history");

        function hideFeedbackMessages() {
            if (feedbackError) {
                feedbackError.hidden = true;
                feedbackError.textContent = "";
            }
            if (feedbackSuccess) {
                feedbackSuccess.hidden = true;
                feedbackSuccess.textContent = "";
            }
        }

        function showFeedbackError(message) {
            if (feedbackError) {
                feedbackError.textContent = message;
                feedbackError.hidden = false;
            }
        }

        function showFeedbackSuccess(message) {
            if (feedbackSuccess) {
                feedbackSuccess.textContent = message;
                feedbackSuccess.hidden = false;
            }
        }

        function openFeedback() {
            feedbackOverlay.hidden = false;
            feedbackOverlay.setAttribute("aria-hidden", "false");
            hideFeedbackMessages();
            if (feedbackMessage) feedbackMessage.focus();
        }

        function closeFeedback() {
            feedbackOverlay.hidden = true;
            feedbackOverlay.setAttribute("aria-hidden", "true");
        }

        feedbackBtn.addEventListener("click", openFeedback);
        if (feedbackClose) feedbackClose.addEventListener("click", closeFeedback);
        feedbackOverlay.addEventListener("click", function (event) {
            if (event.target === feedbackOverlay) closeFeedback();
        });
        document.addEventListener("keydown", function (event) {
            if (event.key === "Escape" && !feedbackOverlay.hidden) closeFeedback();
        });

        function renderFeedbackHistory(items) {
            if (!feedbackHistory) return;
            feedbackHistory.innerHTML = "";
            if (!items.length) {
                var empty = document.createElement("p");
                empty.className = "muted";
                empty.textContent = "Nothing sent yet.";
                feedbackHistory.appendChild(empty);
                return;
            }
            items.forEach(function (item) {
                var row = document.createElement("div");
                row.className = "feedback-history-item";

                var meta = document.createElement("p");
                meta.className = "muted feedback-history-date";
                var parsed = new Date(item.created_at);
                meta.textContent = isNaN(parsed.getTime()) ? item.created_at : parsed.toLocaleString();
                row.appendChild(meta);

                var body = document.createElement("p");
                body.textContent = item.message; // textContent, never innerHTML -- this is stored user text
                row.appendChild(body);

                feedbackHistory.appendChild(row);
            });
        }

        function loadFeedbackHistory() {
            fetch("/feedback")
                .then(function (response) { return response.json(); })
                .then(function (data) { renderFeedbackHistory(data.items || []); })
                .catch(function () { renderFeedbackHistory([]); });
        }

        if (feedbackHistoryToggle) {
            feedbackHistoryToggle.addEventListener("click", function () {
                var showing = !feedbackHistory.hidden;
                if (showing) {
                    feedbackHistory.hidden = true;
                    if (feedbackHistoryLabel) feedbackHistoryLabel.textContent = "View past feedback";
                } else {
                    feedbackHistory.hidden = false;
                    if (feedbackHistoryLabel) feedbackHistoryLabel.textContent = "Hide past feedback";
                    loadFeedbackHistory(); // always refresh -- cheap, and keeps a just-sent note current
                }
            });
        }

        if (feedbackSubmit) {
            feedbackSubmit.addEventListener("click", function () {
                var message = feedbackMessage ? feedbackMessage.value.trim() : "";
                if (!message) {
                    showFeedbackError("Write a note before sending.");
                    return;
                }
                hideFeedbackMessages();
                feedbackSubmit.disabled = true;

                fetch("/feedback", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ message: message }),
                })
                    .then(function (response) {
                        return response.json().catch(function () { return {}; }).then(function (data) {
                            if (!response.ok) throw new Error(data.error || "Something went wrong sending that.");
                            return data;
                        });
                    })
                    .then(function () {
                        if (feedbackMessage) feedbackMessage.value = "";
                        showFeedbackSuccess("Thanks -- saved.");
                        if (feedbackHistory && !feedbackHistory.hidden) loadFeedbackHistory();
                    })
                    .catch(function (err) {
                        showFeedbackError(err.message || "Something went wrong sending that.");
                    })
                    .finally(function () {
                        feedbackSubmit.disabled = false;
                    });
            });
        }
    }

    // ---- "Flag this question" popup (see solutions.html's Flag buttons) ----
    var flagOverlay = document.getElementById("flag-overlay");
    if (flagOverlay) {
        var flagClose = document.getElementById("flag-close");
        var flagMessage = document.getElementById("flag-message");
        var flagSubmit = document.getElementById("flag-submit");
        var flagError = document.getElementById("flag-error");
        var flagSuccess = document.getElementById("flag-success");
        var flagContextLabel = document.getElementById("flag-context-label");
        var flagScreenshotInput = document.getElementById("flag-screenshot");
        var flagScreenshotPreview = document.getElementById("flag-screenshot-preview");
        var flagScreenshotPreviewImg = document.getElementById("flag-screenshot-preview-img");
        var flagScreenshotRemove = document.getElementById("flag-screenshot-remove");
        var flagContext = ""; // set when a Flag button is clicked, sent as-is to /feedback/flag

        function hideFlagMessages() {
            if (flagError) { flagError.hidden = true; flagError.textContent = ""; }
            if (flagSuccess) { flagSuccess.hidden = true; flagSuccess.textContent = ""; }
        }

        function showFlagError(message) {
            if (flagError) { flagError.textContent = message; flagError.hidden = false; }
        }

        function resetFlagScreenshot() {
            if (flagScreenshotInput) flagScreenshotInput.value = "";
            if (flagScreenshotPreview) flagScreenshotPreview.hidden = true;
            if (flagScreenshotPreviewImg) flagScreenshotPreviewImg.src = "";
        }

        function openFlag(context) {
            flagContext = context || "";
            if (flagContextLabel) {
                flagContextLabel.textContent = flagContext ? ("Reporting: " + flagContext) : "";
            }
            if (flagMessage) flagMessage.value = "";
            resetFlagScreenshot();
            hideFlagMessages();
            flagOverlay.hidden = false;
            flagOverlay.setAttribute("aria-hidden", "false");
            if (flagMessage) flagMessage.focus();
        }

        function closeFlag() {
            flagOverlay.hidden = true;
            flagOverlay.setAttribute("aria-hidden", "true");
        }

        document.querySelectorAll("[data-flag-btn]").forEach(function (btn) {
            btn.addEventListener("click", function () {
                var card = btn.closest("[data-problem-id]");
                var context = card ? btn.getAttribute("data-flag-context") || "" : "";
                openFlag(context);
            });
        });

        if (flagClose) flagClose.addEventListener("click", closeFlag);
        flagOverlay.addEventListener("click", function (event) {
            if (event.target === flagOverlay) closeFlag();
        });
        document.addEventListener("keydown", function (event) {
            if (event.key === "Escape" && !flagOverlay.hidden) closeFlag();
        });

        if (flagScreenshotInput) {
            flagScreenshotInput.addEventListener("change", function () {
                var file = flagScreenshotInput.files && flagScreenshotInput.files[0];
                if (!file) { resetFlagScreenshot(); return; }
                if (file.size > 5 * 1024 * 1024) {
                    showFlagError("That screenshot is over 5MB -- try a smaller image.");
                    resetFlagScreenshot();
                    return;
                }
                var reader = new FileReader();
                reader.onload = function () {
                    if (flagScreenshotPreviewImg) flagScreenshotPreviewImg.src = reader.result;
                    if (flagScreenshotPreview) flagScreenshotPreview.hidden = false;
                };
                reader.readAsDataURL(file);
            });
        }

        if (flagScreenshotRemove) {
            flagScreenshotRemove.addEventListener("click", resetFlagScreenshot);
        }

        if (flagSubmit) {
            flagSubmit.addEventListener("click", function () {
                var message = flagMessage ? flagMessage.value.trim() : "";
                if (!message) {
                    showFlagError("Describe what's wrong before sending.");
                    return;
                }
                hideFlagMessages();
                flagSubmit.disabled = true;

                var formData = new FormData();
                formData.append("message", message);
                formData.append("context", flagContext);
                var file = flagScreenshotInput && flagScreenshotInput.files && flagScreenshotInput.files[0];
                if (file) formData.append("screenshot", file);

                fetch("/feedback/flag", { method: "POST", body: formData })
                    .then(function (response) {
                        return response.json().catch(function () { return {}; }).then(function (data) {
                            if (!response.ok) throw new Error(data.error || "Something went wrong sending that.");
                            return data;
                        });
                    })
                    .then(function () {
                        if (flagSuccess) { flagSuccess.textContent = "Thanks -- flagged for review."; flagSuccess.hidden = false; }
                        if (flagMessage) flagMessage.value = "";
                        resetFlagScreenshot();
                        setTimeout(closeFlag, 1200);
                    })
                    .catch(function (err) {
                        showFlagError(err.message || "Something went wrong sending that.");
                    })
                    .finally(function () {
                        flagSubmit.disabled = false;
                    });
            });
        }
    }

    document.querySelectorAll("[data-copy]").forEach(function (btn) {
        btn.addEventListener("click", function () {
            var block = btn.closest(".code-block");
            var code = block ? block.querySelector("pre") : null;
            if (!code) return;
            var original = btn.innerHTML;
            function done() {
                btn.textContent = "Copied";
                setTimeout(function () {
                    btn.innerHTML = original;
                    if (window.lucide) window.lucide.createIcons();
                }, 1200);
            }
            if (navigator.clipboard && navigator.clipboard.writeText) {
                navigator.clipboard.writeText(code.textContent).then(done).catch(done);
            } else {
                done();
            }
        });
    });

    // Correct/Incorrect marking on the Solutions page (see solutions.html).
    // Each solution card carries data-problem-id / data-run-id / data-topic;
    // clicking a grade button posts to /solutions/grade and updates that
    // card's own status in place, with no full page reload. This is what
    // feeds the "closing the loop" weak-topic blending in app.py.
    document.querySelectorAll(".grade-btn").forEach(function (btn) {
        btn.addEventListener("click", function () {
            var card = btn.closest("[data-problem-id]");
            if (!card) return;
            var status = card.querySelector("[data-grade-status]");
            var buttons = card.querySelectorAll(".grade-btn");
            var correct = btn.getAttribute("data-grade") === "correct";

            buttons.forEach(function (b) { b.disabled = true; });
            if (status) status.textContent = "Saving...";

            fetch("/solutions/grade", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    run_id: Number(card.getAttribute("data-run-id")),
                    problem_id: Number(card.getAttribute("data-problem-id")),
                    topic: card.getAttribute("data-topic") || "",
                    correct: correct,
                }),
            })
                .then(function (response) {
                    return response.json().catch(function () { return {}; }).then(function (data) {
                        if (!response.ok) throw new Error(data.error || "Couldn't save that.");
                        return data;
                    });
                })
                .then(function () {
                    buttons.forEach(function (b) { b.classList.remove("is-selected"); });
                    btn.classList.add("is-selected");
                    if (status) status.textContent = "Saved";
                })
                .catch(function (err) {
                    if (status) status.textContent = err.message || "Couldn't save that.";
                })
                .finally(function () {
                    buttons.forEach(function (b) { b.disabled = false; });
                });
        });
    });

    // ---- Timed Mock Test (see paper.html) ----
    // State lives at this top (shared IIFE) scope rather than nested inside
    // an `if (mockTestPanel)` block, so the "Try it yourself" submit
    // handler further below -- a separate feature, on the same page -- can
    // trigger finishMockTest() when every problem's been answered, without
    // the two features needing to know about each other's internals. On
    // any page without a mock-test panel these elements are just null and
    // mtStartedAt never leaves null, so all of this is a no-op there.
    var mockTestPanel = document.getElementById("mock-test-panel");
    var mtRunId = mockTestPanel ? mockTestPanel.getAttribute("data-run-id") : null;
    var mtIdle = document.getElementById("mock-test-idle");
    var mtRunning = document.getElementById("mock-test-running");
    var mtResult = document.getElementById("mock-test-result");
    var mtClock = document.getElementById("mock-test-clock");
    var mtDurationSelect = document.getElementById("mock-test-duration");
    var mtStartBtn = document.getElementById("mock-test-start");
    var mtAnsweredCountEl = document.getElementById("mock-test-answered-count");

    var mtStartedAt = null;
    var mtDurationSeconds = 0;
    var mtIntervalId = null;
    // Every problem card on the page (paper.html's regular, non-custom
    // view) -- a static count taken once at load, since the paper itself
    // doesn't change while a test is running.
    var mtTotalProblems = document.querySelectorAll(".problem-card[data-problem-id]").length;
    var mtAnsweredProblemIds = {};

    function formatClock(totalSeconds) {
        var s = Math.max(0, totalSeconds);
        var m = Math.floor(s / 60);
        var r = s % 60;
        return String(m).padStart(2, "0") + ":" + String(r).padStart(2, "0");
    }

    function tickMockTest() {
        var elapsed = Math.floor((Date.now() - mtStartedAt) / 1000);
        var remaining = mtDurationSeconds - elapsed;
        if (mtClock) {
            // Deliberately doesn't stop or clamp at 00:00 -- see
            // finishMockTest below, the clock is allowed to run into
            // negative/"overtime" time since completing every question or
            // switching tabs are the only two things that end the test now,
            // not the clock reaching zero.
            mtClock.textContent = formatClock(remaining);
            mtClock.classList.toggle("mock-test-clock-overtime", remaining <= 0);
        }
    }

    function updateMockTestAnsweredCount() {
        var count = Object.keys(mtAnsweredProblemIds).length;
        if (mtAnsweredCountEl) {
            mtAnsweredCountEl.textContent = count + " / " + mtTotalProblems + " answered";
        }
        return count;
    }

    // The only two ways a running mock test ends: every problem on the page
    // has had an answer submitted (reasonLabel "completed", triggered from
    // the "Try it yourself" handler below), or the tab was switched away
    // from (reasonLabel "tab-switch", via the visibilitychange listener
    // below) -- there's no manual "Finish Test" button any more.
    function finishMockTest(reasonLabel) {
        if (mtStartedAt === null) return;
        if (mtIntervalId) clearInterval(mtIntervalId);
        var elapsedSeconds = Math.round((Date.now() - mtStartedAt) / 1000);
        var durationMinutes = Math.round(mtDurationSeconds / 60);
        var finishedRunId = mtRunId;
        // Cleared immediately (not in .then()/.finally()) so a second
        // trigger firing before this request resolves -- e.g. answering
        // the last question right as a tab-switch fires -- can't double-post.
        mtStartedAt = null;

        fetch("/paper/mock-test/finish", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                run_id: Number(finishedRunId),
                duration_minutes: durationMinutes,
                elapsed_seconds: elapsedSeconds,
            }),
        })
            .then(function (response) {
                return response.json().catch(function () { return {}; }).then(function (data) {
                    if (!response.ok) throw new Error(data.error || "Couldn't save that attempt.");
                    return data;
                });
            })
            .then(function (data) {
                if (mtRunning) mtRunning.hidden = true;
                if (mtResult) {
                    var minsPart = Math.floor(elapsedSeconds / 60);
                    var secsPart = elapsedSeconds % 60;
                    var timeStr = minsPart + "m " + String(secsPart).padStart(2, "0") + "s";
                    var prefix = reasonLabel === "tab-switch"
                        ? "You switched tabs, so the test ended -- "
                        : "All problems answered -- ";
                    mtResult.textContent = prefix + (data.within_time_limit
                        ? ("finished in " + timeStr + ", within your " + durationMinutes + "-minute limit.")
                        : ("finished in " + timeStr + ", over your " + durationMinutes + "-minute limit."));
                    mtResult.className = "mock-test-result " + (data.within_time_limit ? "mock-test-result-ok" : "mock-test-result-over");
                    mtResult.hidden = false;
                }
            })
            .catch(function (err) {
                if (mtResult) {
                    mtResult.textContent = err.message || "Couldn't save that attempt.";
                    mtResult.className = "mock-test-result mock-test-result-over";
                    mtResult.hidden = false;
                }
            });
    }

    if (mockTestPanel && mtStartBtn) {
        mtStartBtn.addEventListener("click", function () {
            var minutes = Number(mtDurationSelect ? mtDurationSelect.value : 30) || 30;
            mtDurationSeconds = minutes * 60;
            mtStartedAt = Date.now();
            mtAnsweredProblemIds = {};
            updateMockTestAnsweredCount();
            if (mtIdle) mtIdle.hidden = true;
            if (mtResult) mtResult.hidden = true;
            if (mtRunning) mtRunning.hidden = false;
            tickMockTest();
            mtIntervalId = setInterval(tickMockTest, 1000);
        });
    }

    // Switching away from the tab ends a running mock test immediately --
    // see finishMockTest's docstring above for why this (and answering
    // every problem) are now the only two ways it stops.
    document.addEventListener("visibilitychange", function () {
        if (document.hidden && mtStartedAt !== null) {
            finishMockTest("tab-switch");
        }
    });

    // ---- "Try it yourself" answer submission + AI grading (paper.html) ----
    // Deliberately ephemeral -- nothing submitted here is saved anywhere;
    // see grade_attempt() in solvestreak.py and /paper/grade-attempt in
    // app.py for why grading an open-ended coding answer needs a real AI
    // call (costing one of today's generations) rather than a simple
    // right/wrong comparison. Answering every problem on the page also
    // auto-finishes a running mock test, per finishMockTest above.
    //
    // A wrong (non-"correct") verdict offers an optional hint before the
    // learner tries again -- see generate_hint() in solvestreak.py and
    // /paper/hint in app.py. At most 2 hints are ever offered per problem;
    // hintsGiven lives in this closure (one per problem card) rather than
    // anywhere persisted, matching the "nothing here is saved" design above.
    //
    // On a Redo page (see paper_redo.html / /history/papers/<id>/redo),
    // a [data-redo-run-id] element marks which past paper this is, so
    // grade-attempt/hint grade against THAT paper instead of today's live
    // one -- see _resolve_try_it_paper in app.py. Absent on the live
    // /paper page, so redoRunId is null there and behavior is unchanged.
    var redoRunIdEl = document.querySelector("[data-redo-run-id]");
    var redoRunId = redoRunIdEl ? redoRunIdEl.getAttribute("data-redo-run-id") : null;

    document.querySelectorAll("[data-try-submit]").forEach(function (btn) {
        var card = btn.closest("[data-problem-id]");
        if (!card) return;
        var problemId = card.getAttribute("data-problem-id");
        var textarea = card.querySelector("textarea");
        var status = card.querySelector("[data-try-status]");
        var feedbackBox = card.querySelector("[data-try-feedback]");
        var hintPrompt = card.querySelector("[data-try-hint-prompt]");
        var hintBox = card.querySelector("[data-try-hint-box]");
        var hintYesBtn = card.querySelector("[data-try-hint-yes]");
        var hintNoBtn = card.querySelector("[data-try-hint-no]");
        var label = btn.querySelector("[data-btn-label]");
        var hintsGiven = 0;
        var lastAnswer = "";

        btn.addEventListener("click", function () {
            var answer = textarea ? textarea.value.trim() : "";

            if (!answer) {
                if (status) status.textContent = "Write something before submitting.";
                return;
            }

            btn.disabled = true;
            if (textarea) textarea.disabled = true;
            if (status) status.textContent = "Grading...";
            if (feedbackBox) feedbackBox.hidden = true;
            if (hintPrompt) hintPrompt.hidden = true;
            if (hintBox) hintBox.hidden = true;

            fetch("/paper/grade-attempt", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ problem_id: Number(problemId), answer: answer, run_id: redoRunId }),
            })
                .then(function (response) {
                    return response.json().catch(function () { return {}; }).then(function (data) {
                        if (!response.ok) throw new Error(data.error || "Couldn't grade that right now.");
                        return data;
                    });
                })
                .then(function (data) {
                    if (status) status.textContent = "";
                    var verdict = data.verdict || "incorrect";
                    if (feedbackBox) {
                        var verdictLabel = verdict === "correct" ? "Correct"
                            : verdict === "partial" ? "Partially correct"
                            : "Incorrect";
                        feedbackBox.innerHTML = "";
                        var verdictEl = document.createElement("strong");
                        verdictEl.className = "try-verdict try-verdict-" + verdict;
                        verdictEl.textContent = verdictLabel;
                        var feedbackText = document.createElement("p");
                        feedbackText.className = "muted";
                        feedbackText.style.margin = "0.4rem 0 0";
                        feedbackText.textContent = data.feedback || "";
                        feedbackBox.appendChild(verdictEl);
                        feedbackBox.appendChild(feedbackText);
                        feedbackBox.hidden = false;
                    }
                    if (label) label.textContent = "Submit Again";

                    lastAnswer = answer;
                    if (verdict !== "correct" && hintsGiven < 2 && hintPrompt) {
                        hintPrompt.hidden = false;
                    }

                    if (!mtAnsweredProblemIds[problemId]) {
                        mtAnsweredProblemIds[problemId] = true;
                        var answeredCount = updateMockTestAnsweredCount();
                        if (mtStartedAt !== null && mtTotalProblems > 0 && answeredCount >= mtTotalProblems) {
                            finishMockTest("completed");
                        }
                    }
                })
                .catch(function (err) {
                    if (status) status.textContent = err.message || "Couldn't grade that right now.";
                })
                .finally(function () {
                    btn.disabled = false;
                    if (textarea) textarea.disabled = false;
                });
        });

        if (hintNoBtn) {
            hintNoBtn.addEventListener("click", function () {
                if (hintPrompt) hintPrompt.hidden = true;
            });
        }

        if (hintYesBtn) {
            hintYesBtn.addEventListener("click", function () {
                if (hintsGiven >= 2) return;
                var hintNumber = hintsGiven + 1;

                hintYesBtn.disabled = true;
                if (hintNoBtn) hintNoBtn.disabled = true;
                if (hintBox) {
                    hintBox.hidden = false;
                    hintBox.textContent = "Thinking of a hint...";
                }

                fetch("/paper/hint", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ problem_id: Number(problemId), answer: lastAnswer, hint_number: hintNumber, run_id: redoRunId }),
                })
                    .then(function (response) {
                        return response.json().catch(function () { return {}; }).then(function (data) {
                            if (!response.ok) throw new Error(data.error || "Couldn't get a hint right now.");
                            return data;
                        });
                    })
                    .then(function (data) {
                        hintsGiven = hintNumber;
                        if (hintBox) {
                            hintBox.innerHTML = "";
                            var hintLabelEl = document.createElement("span");
                            hintLabelEl.className = "try-hint-label";
                            hintLabelEl.textContent = "Hint " + hintNumber + " of 2";
                            var hintText = document.createElement("p");
                            hintText.className = "muted";
                            hintText.style.margin = "0.3rem 0 0";
                            hintText.textContent = data.hint || "";
                            hintBox.appendChild(hintLabelEl);
                            hintBox.appendChild(hintText);
                        }
                        if (hintPrompt) hintPrompt.hidden = true;
                    })
                    .catch(function (err) {
                        if (hintBox) hintBox.hidden = true;
                        if (status) status.textContent = err.message || "Couldn't get a hint right now.";
                    })
                    .finally(function () {
                        hintYesBtn.disabled = false;
                        if (hintNoBtn) hintNoBtn.disabled = false;
                    });
            });
        }
    });

    document.querySelectorAll("form.js-loading-form").forEach(function (form) {
        form.addEventListener("submit", function () {
            if (!loading) return;
            if (loadingText) {
                loadingText.textContent = form.getAttribute("data-loading-text") || "Analyzing your practice history...";
            }
            loading.hidden = false;
            loading.setAttribute("aria-hidden", "false");
        });
    });

    var months = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
    var days = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];
    var today = new Date();
    var todayIso = today.getFullYear() + "-" + String(today.getMonth() + 1).padStart(2, "0") + "-" + String(today.getDate()).padStart(2, "0");

    document.querySelectorAll("[data-iso-date]").forEach(function (item) {
        var iso = item.getAttribute("data-iso-date");
        if (!iso) return;
        var parts = iso.split("-");
        if (parts.length !== 3) return;
        var date = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
        var dow = item.querySelector("[data-dow]");
        var dom = item.querySelector("[data-dom]");
        var moy = item.querySelector("[data-moy]");
        if (dow) dow.textContent = days[date.getDay()];
        if (dom) dom.textContent = String(date.getDate());
        if (moy) moy.textContent = months[date.getMonth()];
        if (iso === todayIso) item.classList.add("is-today");
    });

    // ---- Saved study plan: per-day checkbox + manual edit (plan.html only) ----
    var planList = document.querySelector("[data-plan-id]");
    if (planList) {
        var planId = planList.getAttribute("data-plan-id");

        function updatePlanProgress() {
            var boxes = planList.querySelectorAll("[data-plan-day-checkbox]");
            var done = 0;
            boxes.forEach(function (b) { if (b.checked) done++; });
            var fill = document.querySelector("[data-plan-progress-fill]");
            var label = document.querySelector("[data-plan-progress-label]");
            var pct = boxes.length ? Math.round((done / boxes.length) * 100) : 0;
            if (fill) fill.style.width = pct + "%";
            if (label) label.textContent = done + " / " + boxes.length + " days done";
        }

        planList.querySelectorAll("[data-plan-day-checkbox]").forEach(function (checkbox) {
            checkbox.addEventListener("change", function () {
                var date = checkbox.getAttribute("data-day-date");
                var badge = checkbox.closest(".plan-day-check").querySelector("[data-plan-day-badge]");
                fetch("/history/plans/" + planId + "/toggle-day", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ date: date }),
                })
                    .then(function (res) { return res.json(); })
                    .then(function (data) {
                        if (data.error) {
                            checkbox.checked = !checkbox.checked;
                            return;
                        }
                        if (badge) {
                            badge.textContent = data.done ? "Done" : "Free";
                            badge.classList.toggle("badge-success", data.done);
                        }
                        updatePlanProgress();
                    })
                    .catch(function () { checkbox.checked = !checkbox.checked; });
            });
        });

        planList.querySelectorAll("[data-plan-day-edit-btn]").forEach(function (editBtn) {
            var date = editBtn.getAttribute("data-day-date");
            var item = editBtn.closest(".timeline-item");
            var view = item.querySelector("[data-plan-day-view]");
            var form = item.querySelector('[data-plan-day-edit-form][data-day-date="' + date + '"]');
            var cancelBtn = form ? form.querySelector("[data-plan-day-cancel-btn]") : null;

            editBtn.addEventListener("click", function () {
                if (!form || !view) return;
                view.hidden = true;
                form.hidden = false;
                editBtn.hidden = true;
            });

            if (cancelBtn) {
                cancelBtn.addEventListener("click", function () {
                    form.hidden = true;
                    view.hidden = false;
                    editBtn.hidden = false;
                });
            }

            if (form) {
                form.addEventListener("submit", function (e) {
                    e.preventDefault();
                    var topicInput = form.querySelector("[data-plan-day-topic-input]");
                    var taskInput = form.querySelector("[data-plan-day-task-input]");
                    var topic = topicInput ? topicInput.value.trim() : "";
                    var task = taskInput ? taskInput.value.trim() : "";

                    fetch("/history/plans/" + planId + "/edit-day", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ date: date, topic: topic, task: task }),
                    })
                        .then(function (res) { return res.json(); })
                        .then(function (data) {
                            if (data.error) return;
                            var topicEl = view.querySelector("[data-plan-day-topic]");
                            var taskEl = view.querySelector("[data-plan-day-task]");
                            if (topicEl) topicEl.textContent = data.topic || "Study day";
                            if (taskEl) taskEl.textContent = data.task || "Practice session";
                            form.hidden = true;
                            view.hidden = false;
                            editBtn.hidden = false;
                        });
                });
            }
        });
    }

    // ---- Custom paper Redo: MCQ (instant, free) + short/long (AI-graded)
    // submission -- see custom_paper_redo.html and the two grading routes
    // in app.py (grade_custom_paper_mcq / grade_custom_paper_answer).
    // No-ops on any other page since it's all gated on this one wrapper.
    var customRedoWrap = document.querySelector("[data-custom-redo-paper-id]");
    if (customRedoWrap) {
        var customRedoPaperId = customRedoWrap.getAttribute("data-custom-redo-paper-id");

        function renderRedoVerdict(feedbackBox, verdictKey, verdictLabel, text) {
            feedbackBox.innerHTML = "";
            var verdictEl = document.createElement("strong");
            verdictEl.className = "try-verdict try-verdict-" + verdictKey;
            verdictEl.textContent = verdictLabel;
            var textEl = document.createElement("p");
            textEl.className = "muted";
            textEl.style.margin = "0.4rem 0 0";
            textEl.textContent = text || "";
            feedbackBox.appendChild(verdictEl);
            feedbackBox.appendChild(textEl);
            feedbackBox.hidden = false;
        }

        customRedoWrap.querySelectorAll('[data-item-type="mcq"]').forEach(function (card) {
            var itemId = card.getAttribute("data-item-id");
            var submitBtn = card.querySelector("[data-redo-mcq-submit]");
            var status = card.querySelector("[data-redo-status]");
            var feedbackBox = card.querySelector("[data-redo-feedback]");
            if (!submitBtn) return;

            submitBtn.addEventListener("click", function () {
                var checked = card.querySelector('input[name="mcq-' + itemId + '"]:checked');
                if (!checked) {
                    if (status) status.textContent = "Pick an option before submitting.";
                    return;
                }
                submitBtn.disabled = true;
                if (status) status.textContent = "Checking...";
                if (feedbackBox) feedbackBox.hidden = true;

                fetch("/history/custom-papers/" + customRedoPaperId + "/grade-mcq", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ item_id: itemId, selected_option: checked.value }),
                })
                    .then(function (res) { return res.json(); })
                    .then(function (data) {
                        submitBtn.disabled = false;
                        if (status) status.textContent = "";
                        if (data.error) {
                            if (status) status.textContent = data.error;
                            return;
                        }
                        card.querySelectorAll(".mcq-option").forEach(function (optLabel) {
                            var input = optLabel.querySelector("input[type=radio]");
                            optLabel.classList.remove("is-correct", "is-incorrect-pick");
                            if (input && input.value === data.correct_option) {
                                optLabel.classList.add("is-correct");
                            } else if (input && input === checked && !data.correct) {
                                optLabel.classList.add("is-incorrect-pick");
                            }
                        });
                        if (feedbackBox) {
                            renderRedoVerdict(
                                feedbackBox,
                                data.correct ? "correct" : "incorrect",
                                data.correct ? "Correct" : "Incorrect",
                                data.explanation
                            );
                        }
                    })
                    .catch(function () {
                        submitBtn.disabled = false;
                        if (status) status.textContent = "Couldn't check that right now. Please try again.";
                    });
            });
        });

        customRedoWrap.querySelectorAll('[data-item-type="short"], [data-item-type="long"]').forEach(function (card) {
            var itemId = card.getAttribute("data-item-id");
            var textarea = card.querySelector("textarea");
            var submitBtn = card.querySelector("[data-redo-answer-submit]");
            var status = card.querySelector("[data-redo-status]");
            var feedbackBox = card.querySelector("[data-redo-feedback]");
            if (!submitBtn) return;

            submitBtn.addEventListener("click", function () {
                var answer = textarea ? textarea.value.trim() : "";
                if (!answer) {
                    if (status) status.textContent = "Write something before submitting.";
                    return;
                }
                submitBtn.disabled = true;
                if (textarea) textarea.disabled = true;
                if (status) status.textContent = "Grading...";
                if (feedbackBox) feedbackBox.hidden = true;

                fetch("/history/custom-papers/" + customRedoPaperId + "/grade-answer", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ item_id: itemId, answer: answer }),
                })
                    .then(function (response) {
                        return response.json().catch(function () { return {}; }).then(function (data) {
                            if (!response.ok) throw new Error(data.error || "Couldn't grade that right now.");
                            return data;
                        });
                    })
                    .then(function (data) {
                        submitBtn.disabled = false;
                        if (textarea) textarea.disabled = false;
                        if (status) status.textContent = "";
                        var verdict = data.verdict || "incorrect";
                        if (feedbackBox) {
                            var verdictLabel = verdict === "correct" ? "Correct"
                                : verdict === "partial" ? "Partially correct"
                                : "Incorrect";
                            renderRedoVerdict(feedbackBox, verdict, verdictLabel, data.feedback);
                        }
                    })
                    .catch(function (err) {
                        submitBtn.disabled = false;
                        if (textarea) textarea.disabled = false;
                        if (status) status.textContent = err.message || "Couldn't grade that right now. Please try again.";
                    });
            });
        });
    }

    // ---- Custom Practice Paper (paper.html only -- no-ops elsewhere) ----
    var customBtn = document.getElementById("custom-paper-btn");
    var normalView = document.getElementById("paper-normal-view");
    var customView = document.getElementById("paper-custom-view");
    if (customBtn && normalView && customView) {
        var backBtn = document.getElementById("custom-paper-back");
        var generateBtn = document.getElementById("custom-paper-generate");
        var errorBox = document.getElementById("custom-paper-error");
        var totalCountEl = document.getElementById("custom-total-count");
        var typeToggles = customView.querySelectorAll(".custom-type-toggle");
        var includeOrCheckbox = document.getElementById("custom-include-or");

        // Each toggle's "count key" -- "mcq" for the flat MCQ row, or
        // "short-1" / "long-10" etc. for a marks row -- matches the
        // data-type-count attribute on its sibling count field in the HTML.
        function countKeyFor(toggle) {
            return toggle.dataset.marks ? (toggle.dataset.type + "-" + toggle.dataset.marks) : toggle.dataset.type;
        }

        function hideCustomError() {
            if (errorBox) {
                errorBox.hidden = true;
                errorBox.textContent = "";
            }
        }

        function showCustomError(message) {
            if (errorBox) {
                errorBox.textContent = message;
                errorBox.hidden = false;
            }
        }

        function showCustomView() {
            normalView.hidden = true;
            customView.hidden = false;
            hideCustomError();
        }

        function showNormalView() {
            customView.hidden = true;
            normalView.hidden = false;
        }

        function updateTotal() {
            var total = 0;
            var sectionTotals = { short: 0, long: 0 };
            typeToggles.forEach(function (toggle) {
                var countEl = customView.querySelector('[data-type-count="' + countKeyFor(toggle) + '"]');
                if (!countEl) return;
                var n = 0;
                if (toggle.checked) {
                    countEl.hidden = false;
                    n = parseInt(countEl.querySelector("input").value, 10);
                    if (isNaN(n) || n < 0) n = 0;
                } else {
                    countEl.hidden = true;
                }
                total += n;
                if (toggle.dataset.marks && sectionTotals.hasOwnProperty(toggle.dataset.type)) {
                    sectionTotals[toggle.dataset.type] += n;
                }
            });
            if (totalCountEl) totalCountEl.textContent = total;
            Object.keys(sectionTotals).forEach(function (qtype) {
                var el = customView.querySelector('[data-marks-section-total="' + qtype + '"]');
                if (el) el.textContent = sectionTotals[qtype];
            });
            return total;
        }

        typeToggles.forEach(function (toggle) {
            toggle.addEventListener("change", updateTotal);
        });
        customView.querySelectorAll('.custom-type-count input[type="number"]').forEach(function (input) {
            input.addEventListener("input", updateTotal);
        });
        updateTotal();

        customBtn.addEventListener("click", showCustomView);
        if (backBtn) backBtn.addEventListener("click", showNormalView);

        if (generateBtn) {
            var generateDefaultHtml = generateBtn.innerHTML;

            generateBtn.addEventListener("click", function () {
                var topicsInput = document.getElementById("custom-topics");
                var topics = topicsInput ? topicsInput.value.trim() : "";

                var counts = {};
                typeToggles.forEach(function (toggle) {
                    if (!toggle.checked) return;
                    var countEl = customView.querySelector('[data-type-count="' + countKeyFor(toggle) + '"] input');
                    var n = countEl ? parseInt(countEl.value, 10) : 0;
                    if (n <= 0) return;
                    if (toggle.dataset.marks) {
                        if (!counts[toggle.dataset.type]) counts[toggle.dataset.type] = {};
                        counts[toggle.dataset.type][toggle.dataset.marks] = n;
                    } else {
                        counts[toggle.dataset.type] = n;
                    }
                });

                var includeOr = includeOrCheckbox ? includeOrCheckbox.checked : false;

                var difficultySelect = document.getElementById("custom-difficulty");
                var difficulty = difficultySelect ? difficultySelect.value : "medium";

                var durationSelect = document.getElementById("custom-duration");
                var duration = durationSelect ? parseInt(durationSelect.value, 10) : 60;

                var theoryPercentSelect = document.getElementById("custom-theory-percent");
                var theoryPercent = theoryPercentSelect ? parseInt(theoryPercentSelect.value, 10) : 50;

                if (!topics) {
                    showCustomError("Enter at least one topic.");
                    return;
                }
                if (Object.keys(counts).length === 0) {
                    showCustomError("Check at least one question type and set how many questions.");
                    return;
                }

                hideCustomError();
                generateBtn.disabled = true;
                generateBtn.textContent = "Generating your paper... this can take a minute";

                fetch("/paper/custom/pdf", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ topics: topics, counts: counts, difficulty: difficulty, duration: duration, theory_percent: theoryPercent, include_or: includeOr }),
                })
                    .then(function (response) {
                        if (!response.ok) {
                            return response.json()
                                .catch(function () { return {}; })
                                .then(function (data) {
                                    throw new Error(data.error || "Something went wrong generating the paper.");
                                });
                        }
                        return response.blob();
                    })
                    .then(function (blob) {
                        var url = window.URL.createObjectURL(blob);
                        var a = document.createElement("a");
                        a.href = url;
                        a.download = "custom_practice_paper.pdf";
                        document.body.appendChild(a);
                        a.click();
                        a.remove();
                        window.URL.revokeObjectURL(url);
                        showNormalView();
                    })
                    .catch(function (err) {
                        showCustomError(err.message || "Something went wrong generating the paper.");
                    })
                    .finally(function () {
                        generateBtn.disabled = false;
                        generateBtn.innerHTML = generateDefaultHtml;
                        if (window.lucide) window.lucide.createIcons();
                    });
            });
        }
    }

    // ---- Custom Notes (notes.html only -- no-ops elsewhere) ----
    var customNotesBtn = document.getElementById("custom-notes-btn");
    var notesNormalView = document.getElementById("notes-normal-view");
    var notesCustomView = document.getElementById("notes-custom-view");
    if (customNotesBtn && notesNormalView && notesCustomView) {
        var notesBackBtn = document.getElementById("custom-notes-back");
        var notesGenerateBtn = document.getElementById("custom-notes-generate");
        var notesErrorBox = document.getElementById("custom-notes-error");

        function hideNotesError() {
            if (notesErrorBox) {
                notesErrorBox.hidden = true;
                notesErrorBox.textContent = "";
            }
        }

        function showNotesError(message) {
            if (notesErrorBox) {
                notesErrorBox.textContent = message;
                notesErrorBox.hidden = false;
            }
        }

        function showNotesCustomView() {
            notesNormalView.hidden = true;
            notesCustomView.hidden = false;
            hideNotesError();
        }

        function showNotesNormalView() {
            notesCustomView.hidden = true;
            notesNormalView.hidden = false;
        }

        customNotesBtn.addEventListener("click", showNotesCustomView);
        if (notesBackBtn) notesBackBtn.addEventListener("click", showNotesNormalView);

        if (notesGenerateBtn) {
            var notesGenerateDefaultHtml = notesGenerateBtn.innerHTML;

            notesGenerateBtn.addEventListener("click", function () {
                var topicsInput = document.getElementById("custom-notes-topics");
                var topics = topicsInput ? topicsInput.value.trim() : "";
                var folderSelect = document.getElementById("custom-notes-folder");
                var folderId = folderSelect ? folderSelect.value : "";

                if (!topics) {
                    showNotesError("Enter at least one topic.");
                    return;
                }

                hideNotesError();
                notesGenerateBtn.disabled = true;
                notesGenerateBtn.textContent = "Generating your notes... this can take a minute";

                fetch("/notes/custom/pdf", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ topics: topics, folder_id: folderId }),
                })
                    .then(function (response) {
                        if (!response.ok) {
                            return response.json()
                                .catch(function () { return {}; })
                                .then(function (data) {
                                    throw new Error(data.error || "Something went wrong generating the notes.");
                                });
                        }
                        return response.blob();
                    })
                    .then(function (blob) {
                        var url = window.URL.createObjectURL(blob);
                        var a = document.createElement("a");
                        a.href = url;
                        a.download = "custom_notes.pdf";
                        document.body.appendChild(a);
                        a.click();
                        a.remove();
                        window.URL.revokeObjectURL(url);
                        showNotesNormalView();
                    })
                    .catch(function (err) {
                        showNotesError(err.message || "Something went wrong generating the notes.");
                    })
                    .finally(function () {
                        notesGenerateBtn.disabled = false;
                        notesGenerateBtn.innerHTML = notesGenerateDefaultHtml;
                        if (window.lucide) window.lucide.createIcons();
                    });
            });
        }
    }

    // ---- Custom Notes folder rename toggle (history_custom_notes.html only) ----
    document.querySelectorAll(".folder-card").forEach(function (card) {
        var viewEl = card.querySelector(".folder-card-view");
        var editEl = card.querySelector(".folder-card-edit");
        var renameBtn = card.querySelector(".folder-rename-btn");
        var cancelBtn = card.querySelector(".folder-cancel-btn");
        if (!viewEl || !editEl || !renameBtn) return;

        renameBtn.addEventListener("click", function () {
            viewEl.hidden = true;
            editEl.hidden = false;
            var input = editEl.querySelector("input[type='text']");
            if (input) {
                input.focus();
                input.select();
            }
        });

        if (cancelBtn) {
            cancelBtn.addEventListener("click", function () {
                editEl.hidden = true;
                viewEl.hidden = false;
            });
        }
    });

    // ---- "Topics Tracked" dashboard stat -> popup listing every tracked topic (index.html only) ----
    var topicsTrackedBtn = document.getElementById("topics-tracked-btn");
    var topicsTrackedOverlay = document.getElementById("topics-tracked-overlay");
    if (topicsTrackedBtn && topicsTrackedOverlay) {
        var topicsTrackedClose = document.getElementById("topics-tracked-close");

        function openTopicsTracked() {
            topicsTrackedOverlay.hidden = false;
            topicsTrackedOverlay.setAttribute("aria-hidden", "false");
        }

        function closeTopicsTracked() {
            topicsTrackedOverlay.hidden = true;
            topicsTrackedOverlay.setAttribute("aria-hidden", "true");
        }

        topicsTrackedBtn.addEventListener("click", openTopicsTracked);
        if (topicsTrackedClose) topicsTrackedClose.addEventListener("click", closeTopicsTracked);
        topicsTrackedOverlay.addEventListener("click", function (event) {
            if (event.target === topicsTrackedOverlay) closeTopicsTracked();
        });
        document.addEventListener("keydown", function (event) {
            if (event.key === "Escape" && !topicsTrackedOverlay.hidden) closeTopicsTracked();
        });
    }

    if (window.lucide) window.lucide.createIcons();
})();

// ---- Liquid-wave cursor hover (signature interaction) ----
// A soft radial glow tracks the cursor across dock items, liquid-glass
// surfaces, primary/secondary buttons and every card (see the matching
// ::before/::after rules in style.css). The same delegated pointermove also
// drives two further cursor-reactive effects on the subset of elements they
// apply to: a gentle tilt-toward-cursor on cards, and a small magnetic nudge
// on primary buttons. All three share one rAF-throttled listener rather than
// three separate ones, so the cost stays flat no matter how many reactive
// elements are on a page. Skipped entirely when the user prefers reduced
// motion -- the CSS already disables the transition/opacity change in that
// case, but not attaching the listener at all avoids the per-move work too.
(function () {
    var reduceMotionQuery = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)");
    if (reduceMotionQuery && reduceMotionQuery.matches) return;

    // Tilt and the magnetic nudge are cursor-precision effects -- only worth
    // doing with a real mouse/trackpad, where "toward the cursor" is a
    // single, stable point. On touch there's no hover to begin with (every
    // pointermove here already bails on touch pointers below); this query
    // is what gates a fine-pointer mouse on a narrow/touch-capable laptop
    // the same way the CSS's own (hover: hover) and (pointer: fine) guards
    // do, so JS and CSS never disagree about when these are "on".
    var fineHoverQuery = window.matchMedia && window.matchMedia("(hover: hover) and (pointer: fine)");
    var fineHover = !fineHoverQuery || fineHoverQuery.matches;

    // .cursor-settings-card (the Cursor Effects picker + customize panel in
    // Settings) is excluded from the .card match -- the glow tracked across
    // the whole big card instead of each small effect swatch was distracting
    // while trying to click precisely there.
    var SELECTOR = ".dock-item, .liquid-glass, .btn, .icon-btn, .card:not(.cursor-settings-card), .stat-card, .grade-btn, .flag-btn, .history-box, .folder-card, .deadline-item, .mock-test-panel, .google-btn, .streak-pill";
    var TILT_SELECTOR = ".card, .stat-card, .topic-card, .problem-card, .solution-card, .history-box, .folder-card, .mock-test-panel, .form-card, .login-card";
    var MAGNET_SELECTOR = ".btn-primary, .dock-brand, .google-btn";
    var TILT_MAX_DEG = 4.5;
    var MAGNET_MAX_PX = 5;

    // Settings -> Interface Effects "Cursor Tilt" toggle. Glow has its own
    // CSS-level off-switch (:root[data-fx-glow="off"] in style.css, since
    // part of it is a plain :hover rule that fires with no JS involved at
    // all), but tilt is 100% JS-driven -- the CSS transform already
    // defaults --tilt-x/--tilt-y to 0deg when unset, so simply never
    // setting them here is a complete, sufficient off-switch on its own.
    function tiltEnabled() {
        return document.documentElement.getAttribute("data-fx-tilt") !== "off";
    }

    var pendingEvent = null;
    var rafId = null;
    var tiltEl = null;
    var magnetEl = null;

    function settle(el, props) {
        if (!el) return;
        for (var i = 0; i < props.length; i++) el.style.removeProperty(props[i]);
    }

    function applyPending() {
        rafId = null;
        if (!pendingEvent) return;
        var el = pendingEvent.el;
        var x = pendingEvent.x;
        var y = pendingEvent.y;
        var rect = el.getBoundingClientRect();

        if (rect.width && rect.height) {
            var mx = ((x - rect.left) / rect.width) * 100;
            var my = ((y - rect.top) / rect.height) * 100;
            el.style.setProperty("--mx", mx + "%");
            el.style.setProperty("--my", my + "%");

            if (fineHover && tiltEnabled() && el.matches(TILT_SELECTOR)) {
                // Offset from center, normalized to roughly [-1, 1] on each
                // axis, then capped to a small rotation -- enough to read
                // as "leaning toward you", never enough to hurt readability.
                var nx = (x - rect.left) / rect.width - 0.5;
                var ny = (y - rect.top) / rect.height - 0.5;
                el.style.setProperty("--tilt-y", (nx * 2 * TILT_MAX_DEG).toFixed(2) + "deg");
                el.style.setProperty("--tilt-x", (ny * -2 * TILT_MAX_DEG).toFixed(2) + "deg");
                if (tiltEl && tiltEl !== el) settle(tiltEl, ["--tilt-x", "--tilt-y"]);
                tiltEl = el;
            } else if (tiltEl && tiltEl !== el) {
                settle(tiltEl, ["--tilt-x", "--tilt-y"]);
                tiltEl = null;
            }

            if (fineHover && el.matches(MAGNET_SELECTOR)) {
                var dx = x - (rect.left + rect.width / 2);
                var dy = y - (rect.top + rect.height / 2);
                var nudgeX = Math.max(-1, Math.min(1, dx / (rect.width / 2))) * MAGNET_MAX_PX;
                var nudgeY = Math.max(-1, Math.min(1, dy / (rect.height / 2))) * MAGNET_MAX_PX;
                el.style.setProperty("--magnet-x", nudgeX.toFixed(2) + "px");
                el.style.setProperty("--magnet-y", nudgeY.toFixed(2) + "px");
                if (magnetEl && magnetEl !== el) settle(magnetEl, ["--magnet-x", "--magnet-y"]);
                magnetEl = el;
            } else if (magnetEl && magnetEl !== el) {
                settle(magnetEl, ["--magnet-x", "--magnet-y"]);
                magnetEl = null;
            }
        }
        pendingEvent = null;
    }

    document.addEventListener(
        "pointermove",
        function (event) {
            if (event.pointerType === "touch") return;
            var el = event.target.closest ? event.target.closest(SELECTOR) : null;
            if (!el) {
                // Cursor moved off every reactive element at once (e.g. onto
                // plain page background) -- settle whichever elements were
                // mid-effect instead of leaving them pinned at their last
                // offset until some other element happens to re-trigger.
                if (tiltEl) {
                    settle(tiltEl, ["--tilt-x", "--tilt-y"]);
                    tiltEl = null;
                }
                if (magnetEl) {
                    settle(magnetEl, ["--magnet-x", "--magnet-y"]);
                    magnetEl = null;
                }
                return;
            }
            pendingEvent = { el: el, x: event.clientX, y: event.clientY };
            if (rafId === null) rafId = requestAnimationFrame(applyPending);
        },
        { passive: true }
    );
})();

// ---- Liquid ripple (signature interaction) ----
// A short-lived span spawned at the cursor's entry point on every
// liquid-reactive surface, expanding outward and fading -- the "subtle
// ripple that spreads outward" from the brief. Triggered on pointerenter
// rather than click so it reads as a hover reaction, not a click
// acknowledgement; gated to fine-pointer hover for the same reason the
// tilt/magnet effects above are, and skipped under reduced motion.
(function () {
    var reduceMotionQuery = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)");
    if (reduceMotionQuery && reduceMotionQuery.matches) return;

    var fineHoverQuery = window.matchMedia && window.matchMedia("(hover: hover) and (pointer: fine)");
    if (fineHoverQuery && !fineHoverQuery.matches) return;

    // Same .cursor-settings-card exclusion as the glow effect above -- a
    // ripple sized to the whole card on every click inside the effect grid
    // was the main complaint.
    var RIPPLE_SELECTOR = ".dock-item, .liquid-glass, .btn, .icon-btn, .card:not(.cursor-settings-card), .stat-card, .grade-btn, .flag-btn, .history-box, .folder-card, .deadline-item, .mock-test-panel, .google-btn, .streak-pill";

    // Settings -> Interface Effects: "Ripple Effect" on/off (checked live,
    // not cached, so toggling it takes effect immediately with no reload)
    // and "Ripple Size" (a 50-250% slider, applied on top of the base 1.5x
    // the original design used; ripple brightness is pure CSS -- see
    // var(--fx-ripple-brightness) on .liquid-ripple in style.css).
    function rippleEnabled() {
        return document.documentElement.getAttribute("data-fx-ripple") !== "off";
    }

    function rippleSizeMultiplier() {
        var pct = parseFloat(document.documentElement.style.getPropertyValue("--fx-ripple-size"));
        if (!pct || pct <= 0) pct = 100;
        return 1.5 * (pct / 100);
    }

    function spawnRipple(el, x, y) {
        var rect = el.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        var size = Math.max(rect.width, rect.height) * rippleSizeMultiplier();
        var span = document.createElement("span");
        span.className = "liquid-ripple";
        span.style.width = size + "px";
        span.style.height = size + "px";
        span.style.left = (x - rect.left - size / 2) + "px";
        span.style.top = (y - rect.top - size / 2) + "px";
        span.addEventListener("animationend", function () {
            span.remove();
        });
        el.appendChild(span);
    }

    document.addEventListener(
        "pointerenter",
        function (event) {
            if (event.pointerType === "touch") return;
            if (!rippleEnabled()) return;
            var el = event.target.closest ? event.target.closest(RIPPLE_SELECTOR) : null;
            if (!el) return;
            spawnRipple(el, event.clientX, event.clientY);
        },
        { passive: true, capture: true }
    );

    document.addEventListener(
        "pointerdown",
        function (event) {
            if (!rippleEnabled()) return;
            var el = event.target.closest ? event.target.closest(RIPPLE_SELECTOR) : null;
            if (!el) return;
            spawnRipple(el, event.clientX, event.clientY);
        },
        { passive: true, capture: true }
    );
})();

// ---- Dock magnetic magnification ----
// macOS-Dock-style magnification: every item in the floating horizontal bar
// scales up and lifts slightly as the cursor approaches, with a falloff
// based on horizontal distance from the cursor to each item's center, and
// settles back to neutral via the dock-item transition when the cursor
// leaves. Scoped to the dock element itself rather than delegated through
// the document, since it needs to touch every item on each move, not just
// the one under the cursor.
(function () {
    var dock = document.getElementById("dock");
    if (!dock) return;

    var reduceMotionQuery = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)");
    if (reduceMotionQuery && reduceMotionQuery.matches) return;

    var fineHoverQuery = window.matchMedia && window.matchMedia("(hover: hover) and (pointer: fine)");
    if (fineHoverQuery && !fineHoverQuery.matches) return;

    var RADIUS = 90; // px of influence along the row
    var MAX_SCALE = 1.22;
    var MAX_LIFT = 7; // px

    var rafId = null;
    var pendingXY = null;

    function settleAll() {
        var items = dock.querySelectorAll(".dock-item");
        for (var i = 0; i < items.length; i++) {
            items[i].style.removeProperty("--dock-scale");
            items[i].style.removeProperty("--dock-lift");
        }
    }

    function apply() {
        rafId = null;
        if (!pendingXY) return;
        var dockRect = dock.getBoundingClientRect();
        // A magnified item should rise AWAY from the edge the dock is
        // pinned to, like a real dock icon -- down, away from a top bar;
        // up, away from a bottom bar. Read which edge it's currently
        // anchored to from its own position rather than hardcoding a
        // breakpoint, since that's exactly what .dock's CSS already
        // decides (top on desktop, bottom on mobile; see style.css).
        var liftSign = dockRect.top + dockRect.height / 2 < window.innerHeight / 2 ? 1 : -1;
        var items = dock.querySelectorAll(".dock-item");
        for (var i = 0; i < items.length; i++) {
            var itemRect = items[i].getBoundingClientRect();
            var center = itemRect.left + itemRect.width / 2;
            var dist = Math.abs(pendingXY.x - center);
            var factor = Math.max(0, 1 - dist / RADIUS);
            items[i].style.setProperty("--dock-scale", (1 + factor * (MAX_SCALE - 1)).toFixed(3));
            items[i].style.setProperty("--dock-lift", (liftSign * factor * MAX_LIFT).toFixed(2) + "px");
        }
        pendingXY = null;
    }

    dock.addEventListener(
        "pointermove",
        function (event) {
            if (event.pointerType === "touch") return;
            pendingXY = { x: event.clientX, y: event.clientY };
            if (rafId === null) rafId = requestAnimationFrame(apply);
        },
        { passive: true }
    );

    dock.addEventListener("pointerleave", function () {
        pendingXY = null;
        if (rafId !== null) {
            cancelAnimationFrame(rafId);
            rafId = null;
        }
        settleAll();
    });
})();

(function () {
    // ---- Focus/away time tracking (Notes/Paper/Solutions/Redo pages) ----
    // Built entirely on the Page Visibility API (document.hidden /
    // "visibilitychange"). Honest limits, matching the note on
    // /focus/report in app.py: this can only tell whether SOLVESTREAK'S
    // OWN TAB lost visibility or focus. Switching to another browser tab,
    // switching to a completely different application, and minimizing the
    // window are all the exact same "hidden" event from here -- there is
    // no way to tell them apart, and no way to see what someone switched
    // to or what else is running on their computer. This only ever
    // measures "was this tab the visible one," nothing more.
    //
    // createFocusTracker() accumulates visible/away time using a "settle
    // since last transition" pattern: each visibilitychange event adds
    // the time since the previous transition to whichever bucket was
    // active during that interval, then starts timing the new interval.
    // flushAndReset() settles whatever's in progress, hands back the
    // totals so far (rounded to whole seconds), and zeroes the
    // accumulators so the next chunk doesn't double-count.
    function createFocusTracker() {
        var wasHidden = document.hidden;
        var lastTransitionAt = Date.now();
        var visibleMs = 0;
        var awayMs = 0;
        var awayCount = 0;

        function settle() {
            var now = Date.now();
            var delta = now - lastTransitionAt;
            if (delta > 0) {
                if (wasHidden) {
                    awayMs += delta;
                } else {
                    visibleMs += delta;
                }
            }
            lastTransitionAt = now;
            wasHidden = document.hidden;
        }

        function onVisibilityChange() {
            // Count the burst BEFORE settling, since settle() is what
            // flips wasHidden over to the new state -- we want "went
            // away" counted once per transition into hidden, not once
            // per tick.
            if (document.hidden) {
                awayCount += 1;
            }
            settle();
        }

        document.addEventListener("visibilitychange", onVisibilityChange);

        return {
            flushAndReset: function () {
                settle();
                var chunk = {
                    visible_seconds: Math.round(visibleMs / 1000),
                    away_seconds: Math.round(awayMs / 1000),
                    away_count: awayCount,
                };
                visibleMs = 0;
                awayMs = 0;
                awayCount = 0;
                return chunk;
            },
            teardown: function () {
                document.removeEventListener("visibilitychange", onVisibilityChange);
            },
        };
    }

    var marker = document.querySelector("[data-focus-run-id]");
    if (!marker) return;
    var focusRunId = marker.getAttribute("data-focus-run-id");
    var focusPage = marker.getAttribute("data-focus-page");
    if (!focusRunId || !focusPage) return;

    var focusTracker = createFocusTracker();

    function reportFocusChunk() {
        var chunk = focusTracker.flushAndReset();
        // Nothing worth a round trip -- e.g. two visibility flips close
        // enough together that neither bucket reached a full second.
        if (chunk.visible_seconds < 1 && chunk.away_seconds < 1) return;

        var payload = JSON.stringify({
            run_id: Number(focusRunId),
            page: focusPage,
            visible_seconds: chunk.visible_seconds,
            away_seconds: chunk.away_seconds,
            away_count: chunk.away_count,
        });

        var sent = false;
        if (navigator.sendBeacon) {
            try {
                sent = navigator.sendBeacon("/focus/report", new Blob([payload], { type: "application/json" }));
            } catch (e) {
                sent = false;
            }
        }
        if (!sent) {
            // Fallback for browsers without sendBeacon (or where it
            // throws) -- keepalive lets the request survive the page
            // unloading, same as sendBeacon is meant to.
            fetch("/focus/report", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: payload,
                keepalive: true,
            }).catch(function () {});
        }
    }

    // Report a chunk every time the tab goes away (captures the visible
    // time that just ended), and once more on pagehide as a safety net
    // for whatever's accumulated since the last hide (covers closing the
    // tab/navigating away while it's still visible).
    document.addEventListener("visibilitychange", function () {
        if (document.hidden) reportFocusChunk();
    });
    window.addEventListener("pagehide", reportFocusChunk);
})();
