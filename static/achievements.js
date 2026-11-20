/**
 * Solvestreak -- Fantasy RPG Master Achievement System
 * 3D Tilt, Rarity Filtering, High-Contrast Interactive Inspection,
 * Archetype Unlock Animations, Dynamic Particle Canvases, and Toast Celebrations.
 */
(function () {
    "use strict";

    // -------------------------------------------------------------------------
    // 1. Dynamic Canvas Particle System
    // -------------------------------------------------------------------------
    var canvas = null;
    var ctx = null;
    var particles = [];
    var animFrameId = null;

    function initCanvas() {
        canvas = document.getElementById("achievement-particle-canvas");
        if (!canvas) return;
        ctx = canvas.getContext("2d");
        resizeCanvas();
    }

    function resizeCanvas() {
        if (!canvas) return;
        var rect = canvas.getBoundingClientRect();
        canvas.width = rect.width * (window.devicePixelRatio || 1);
        canvas.height = rect.height * (window.devicePixelRatio || 1);
        if (ctx) ctx.scale(window.devicePixelRatio || 1, window.devicePixelRatio || 1);
    }

    function getPaletteForBadge(badgeId, rarity) {
        var id = (badgeId || "").toLowerCase();
        // Dragons: Emerald and Radiant Gold
        if (id.indexOf("dragon") !== -1 || id.indexOf("grandmaster") !== -1) {
            return ["#10B981", "#34D399", "#FDE047", "#D4AF37", "#047857", "#FFFFFF"];
        }
        // Phoenix: Solar Gold, Crimson Ember, Emerald Flames
        if (id.indexOf("phoenix") !== -1 || id.indexOf("reborn") !== -1 || id.indexOf("swear") !== -1 || id.indexOf("chosen") !== -1) {
            return ["#F59E0B", "#FDE047", "#EF4444", "#10B981", "#FFFBEB", "#D97706"];
        }
        // Crowns: Royal Imperial Gold & Diamonds
        if (id.indexOf("crown") !== -1 || id.indexOf("sovereign") !== -1 || id.indexOf("500") !== -1) {
            return ["#FFD700", "#FFFBEB", "#10B981", "#E2E8F0", "#FBBF24"];
        }
        // Time / Hourglass / Chronos
        if (id.indexOf("time") !== -1 || id.indexOf("clock") !== -1 || id.indexOf("chronos") !== -1 || id.indexOf("procrastinator") !== -1) {
            return ["#FBBF24", "#D97706", "#B45309", "#FEF3C7", "#92400E"];
        }
        // Brain / AI / Neural
        if (id.indexOf("brain") !== -1 || id.indexOf("intelligence") !== -1 || id.indexOf("machine") !== -1 || id.indexOf("singularity") !== -1 || id.indexOf("prompt") !== -1 || id.indexOf("logic") !== -1) {
            return ["#00F0FF", "#10B981", "#34D399", "#FDE047", "#E0E7FF", "#38BDF8"];
        }
        // Blades / Crystals
        if (id.indexOf("sword") !== -1 || id.indexOf("blade") !== -1 || id.indexOf("unbreakable") !== -1 || id.indexOf("untouchable") !== -1 || id.indexOf("unlocker") !== -1 || id.indexOf("assassin") !== -1) {
            return ["#FFFFFF", "#6EE7B7", "#10B981", "#FCD34D", "#94A3B8"];
        }
        // Celestial / Night / Stars
        if (id.indexOf("star") !== -1 || id.indexOf("night") !== -1 || id.indexOf("infinity") !== -1 || id.indexOf("ordinary") !== -1) {
            return ["#38BDF8", "#FFFFFF", "#FDE68A", "#34D399", "#818CF8"];
        }
        // Rarity default fallbacks
        if (rarity === "Legendary") {
            return ["#FFD700", "#10B981", "#34D399", "#FFFFFF", "#38BDF8"];
        }
        if (rarity === "Epic") {
            return ["#FDE047", "#EAB308", "#10B981", "#FFFBEB"];
        }
        if (rarity === "Rare") {
            return ["#38BDF8", "#CBD5E1", "#FCD34D", "#10B981"];
        }
        return ["#FDE68A", "#D97706", "#92400E", "#10B981"];
    }

    function triggerParticles(originX, originY, badgeId, rarity) {
        if (!canvas || !ctx) return;
        particles = [];
        var isLegendary = rarity === "Legendary";
        var count = isLegendary ? 140 : 75;
        var colors = getPaletteForBadge(badgeId, rarity);

        for (var i = 0; i < count; i++) {
            var angle = Math.random() * Math.PI * 2;
            var speed = Math.random() * (isLegendary ? 8.5 : 5.8) + 1.5;
            var size = Math.random() * (isLegendary ? 4.8 : 3.6) + 1.2;
            var shape = isLegendary && Math.random() > 0.35 ? "sparkle" : (Math.random() > 0.65 ? "star" : "circle");

            particles.push({
                x: originX,
                y: originY,
                vx: Math.cos(angle) * speed,
                vy: Math.sin(angle) * speed - (isLegendary ? 2.2 : 1.2),
                size: size,
                color: colors[Math.floor(Math.random() * colors.length)],
                alpha: 1,
                decay: Math.random() * 0.014 + 0.010,
                rotation: Math.random() * Math.PI * 2,
                vRot: (Math.random() - 0.5) * 0.14,
                shape: shape
            });
        }

        if (animFrameId) cancelAnimationFrame(animFrameId);
        renderParticles();
    }

    function renderParticles() {
        if (!canvas || !ctx) return;
        var rect = canvas.getBoundingClientRect();
        ctx.clearRect(0, 0, rect.width, rect.height);

        var active = 0;
        for (var i = 0; i < particles.length; i++) {
            var p = particles[i];
            if (p.alpha <= 0) continue;
            active++;

            p.x += p.vx;
            p.y += p.vy;
            p.vy += 0.11; // gentle gravity
            p.vx *= 0.985;
            p.alpha -= p.decay;
            p.rotation += p.vRot;

            ctx.save();
            ctx.globalAlpha = Math.max(0, p.alpha);
            ctx.translate(p.x, p.y);
            ctx.rotate(p.rotation);
            ctx.fillStyle = p.color;

            if (p.shape === "sparkle") {
                ctx.beginPath();
                ctx.moveTo(0, -p.size * 1.6);
                ctx.lineTo(p.size * 0.4, -p.size * 0.4);
                ctx.lineTo(p.size * 1.6, 0);
                ctx.lineTo(p.size * 0.4, p.size * 0.4);
                ctx.lineTo(0, p.size * 1.6);
                ctx.lineTo(-p.size * 0.4, p.size * 0.4);
                ctx.lineTo(-p.size * 1.6, 0);
                ctx.lineTo(-p.size * 0.4, -p.size * 0.4);
                ctx.closePath();
                ctx.fill();
            } else if (p.shape === "star") {
                ctx.beginPath();
                for (var s = 0; s < 4; s++) {
                    ctx.rotate(Math.PI / 2);
                    ctx.lineTo(0, -p.size * 1.6);
                    ctx.lineTo(p.size * 0.35, 0);
                }
                ctx.closePath();
                ctx.fill();
            } else {
                ctx.beginPath();
                ctx.arc(0, 0, p.size, 0, Math.PI * 2);
                ctx.fill();
            }

            ctx.restore();
        }

        if (active > 0) {
            animFrameId = requestAnimationFrame(renderParticles);
        } else {
            ctx.clearRect(0, 0, rect.width, rect.height);
        }
    }

    // -------------------------------------------------------------------------
    // 2. 3D Card Hover Tilt
    // -------------------------------------------------------------------------
    var MAX_CARD_TILT = 5.5; // degrees

    function initCardTilt() {
        var cards = document.querySelectorAll(".achievement-card");
        cards.forEach(function (card) {
            card.addEventListener("mousemove", function (e) {
                var rect = card.getBoundingClientRect();
                var x = e.clientX - rect.left;
                var y = e.clientY - rect.top;
                var nx = (x / rect.width) - 0.5;
                var ny = (y / rect.height) - 0.5;

                card.style.setProperty("--achieve-tilt-y", (nx * 2 * MAX_CARD_TILT).toFixed(2) + "deg");
                card.style.setProperty("--achieve-tilt-x", (ny * -2 * MAX_CARD_TILT).toFixed(2) + "deg");
            });

            card.addEventListener("mouseleave", function () {
                card.style.setProperty("--achieve-tilt-x", "0deg");
                card.style.setProperty("--achieve-tilt-y", "0deg");
            });
        });
    }

    // -------------------------------------------------------------------------
    // 3. Rarity Filter System
    // -------------------------------------------------------------------------
    function initFilters() {
        var filterButtons = document.querySelectorAll(".achievement-filter-row .filter-pill");
        var cards = document.querySelectorAll(".achievement-card");

        filterButtons.forEach(function (btn) {
            btn.addEventListener("click", function () {
                filterButtons.forEach(function (b) {
                    b.classList.remove("is-active");
                    b.setAttribute("aria-selected", "false");
                });
                btn.classList.add("is-active");
                btn.setAttribute("aria-selected", "true");

                var filter = btn.getAttribute("data-filter");
                cards.forEach(function (card) {
                    var rarity = card.getAttribute("data-achievement-rarity");
                    var isEarned = card.classList.contains("is-earned");

                    if (filter === "all") {
                        card.style.display = "";
                    } else if (filter === "earned") {
                        card.style.display = isEarned ? "" : "none";
                    } else if (filter === "locked") {
                        card.style.display = !isEarned ? "" : "none";
                    } else if (rarity && rarity.toLowerCase() === filter.toLowerCase()) {
                        card.style.display = "";
                    } else {
                        card.style.display = "none";
                    }
                });
            });
        });
    }

    // -------------------------------------------------------------------------
    // 4. Interactive Detail Modal & Unlock Sequence
    // -------------------------------------------------------------------------
    var modalBackdrop = null;
    var modalCloseBtn = null;
    var btnCloseModal = null;
    var btnPlayUnlock = null;
    var modalImg = null;
    var modalStage = null;
    var modalShockwave = null;
    var modalRays = null;
    var modalRarity = null;
    var modalStatus = null;
    var modalTitle = null;
    var modalSubtitle = null;
    var modalDesc = null;
    var modalReq = null;
    var modalProgress = null;
    var modalDate = null;
    var modalHint = null;
    var currentBadgeData = null;

    function initModal() {
        modalBackdrop = document.getElementById("achievement-modal");
        if (!modalBackdrop) return;

        modalCloseBtn = document.getElementById("achievement-modal-close");
        btnCloseModal = document.getElementById("btn-close-achievement-modal");
        btnPlayUnlock = document.getElementById("btn-play-achievement-anim");
        modalImg = document.getElementById("modal-achieve-img");
        modalStage = document.getElementById("achievement-modal-stage");
        modalShockwave = document.getElementById("modal-shockwave-ring");
        modalRays = document.getElementById("modal-celestial-rays");
        modalRarity = document.getElementById("modal-achieve-rarity");
        modalStatus = document.getElementById("modal-achieve-status");
        modalTitle = document.getElementById("modal-achieve-title");
        modalSubtitle = document.getElementById("modal-achieve-subtitle");
        modalDesc = document.getElementById("modal-achieve-desc");
        modalReq = document.getElementById("modal-achieve-req");
        modalProgress = document.getElementById("modal-achieve-progress");
        modalDate = document.getElementById("modal-achieve-date");
        modalHint = document.getElementById("modal-hint-text");

        // Close handlers
        if (modalCloseBtn) modalCloseBtn.addEventListener("click", closeModal);
        if (btnCloseModal) btnCloseModal.addEventListener("click", closeModal);
        modalBackdrop.addEventListener("click", function (e) {
            if (e.target === modalBackdrop) closeModal();
        });

        document.addEventListener("keydown", function (e) {
            if (e.key === "Escape" && modalBackdrop.classList.contains("is-open")) {
                closeModal();
            }
        });

        // Stage 3D mouse tilt tracking
        if (modalStage && modalImg) {
            modalStage.addEventListener("mousemove", function (e) {
                var rect = modalStage.getBoundingClientRect();
                var nx = ((e.clientX - rect.left) / rect.width) - 0.5;
                var ny = ((e.clientY - rect.top) / rect.height) - 0.5;
                modalImg.style.setProperty("--achieve-m-y", (nx * 20).toFixed(2) + "deg");
                modalImg.style.setProperty("--achieve-m-x", (ny * -20).toFixed(2) + "deg");
            });

            modalStage.addEventListener("mouseleave", function () {
                modalImg.style.setProperty("--achieve-m-x", "0deg");
                modalImg.style.setProperty("--achieve-m-y", "0deg");
            });
        }

        // Card click listeners
        var cards = document.querySelectorAll(".achievement-card");
        cards.forEach(function (card) {
            card.addEventListener("click", function () {
                openModalFromCard(card);
            });

            card.addEventListener("keydown", function (e) {
                if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    openModalFromCard(card);
                }
            });
        });

        // Play Unlock Animation trigger
        if (btnPlayUnlock) {
            btnPlayUnlock.addEventListener("click", function () {
                triggerUnlockAnimation();
            });
        }
    }

    function openModalFromCard(card) {
        if (!card) return;
        var data = {
            id: card.getAttribute("data-achievement-id"),
            name: card.getAttribute("data-achievement-name"),
            subtitle: card.getAttribute("data-achievement-subtitle"),
            rarity: card.getAttribute("data-achievement-rarity"),
            desc: card.getAttribute("data-achievement-desc"),
            svg: card.getAttribute("data-achievement-svg"),
            earned: card.getAttribute("data-achievement-earned") === "true",
            earnedDate: card.getAttribute("data-achievement-date"),
            progressPct: card.getAttribute("data-achievement-progress"),
            progressLabel: card.getAttribute("data-achievement-label"),
            hint: card.getAttribute("data-achievement-hint"),
            target: card.getAttribute("data-achievement-target"),
            current: card.getAttribute("data-achievement-current")
        };
        openModalWithData(data);
    }

    function openModalWithData(data) {
        currentBadgeData = data;
        if (!modalBackdrop) return;

        // Set Image & Alt
        modalImg.src = "/static/badges/" + data.svg;
        modalImg.alt = data.name + " Badge";

        // Set Metadata
        modalRarity.textContent = data.rarity.toUpperCase();
        modalRarity.className = "achieve-rarity-pill rarity-" + data.rarity.toLowerCase();

        var dateRow = document.getElementById("modal-stat-date-row");

        if (data.earned) {
            modalStatus.textContent = "Unlocked";
            modalStatus.className = "achieve-status-pill is-earned";
            if (dateRow) dateRow.style.display = "flex";
            if (modalDate) modalDate.textContent = data.earnedDate || "Earned";
        } else {
            modalStatus.textContent = "Locked";
            modalStatus.className = "achieve-status-pill is-locked";
            if (dateRow) dateRow.style.display = "flex";
            if (modalDate) modalDate.textContent = "Not yet achieved";
        }

        modalTitle.textContent = data.name;
        modalSubtitle.textContent = data.subtitle;
        modalDesc.textContent = data.desc;
        modalReq.textContent = data.desc;
        modalProgress.textContent = data.progressLabel + " (" + data.progressPct + "%)";
        if (modalHint) modalHint.textContent = data.hint;

        // Open modal
        modalBackdrop.classList.add("is-open");
        modalBackdrop.setAttribute("aria-hidden", "false");
        document.body.style.overflow = "hidden";

        if (window.lucide && typeof window.lucide.createIcons === "function") {
            window.lucide.createIcons();
        }

        resizeCanvas();
    }

    function closeModal() {
        if (!modalBackdrop) return;
        modalBackdrop.classList.remove("is-open");
        modalBackdrop.setAttribute("aria-hidden", "true");
        document.body.style.overflow = "";

        if (modalShockwave) modalShockwave.classList.remove("animating");
        if (modalRays) modalRays.classList.remove("animating");
        if (modalImg) {
            modalImg.className = "modal-achieve-img";
        }
        var modalCard = document.getElementById("achievement-modal-card");
        if (modalCard) modalCard.classList.remove("is-legendary-coronation");
        if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
    }

    function triggerUnlockAnimation() {
        if (!modalImg || !currentBadgeData) return;

        var id = (currentBadgeData.id || "").toLowerCase();
        var rarity = currentBadgeData.rarity;
        var isLegendary = rarity === "Legendary";

        // Reset classes
        modalImg.className = "modal-achieve-img";
        if (modalShockwave) modalShockwave.classList.remove("animating");
        if (modalRays) modalRays.classList.remove("animating");
        var modalCard = document.getElementById("achievement-modal-card");
        if (modalCard) modalCard.classList.remove("is-legendary-coronation");

        void modalImg.offsetWidth; // Force DOM reflow

        // Determine Archetype Animation
        var animClass = "is-unlocking";
        if (id.indexOf("dragon") !== -1 || id.indexOf("grandmaster") !== -1) {
            animClass = "anim-dragon";
        } else if (id.indexOf("phoenix") !== -1 || id.indexOf("reborn") !== -1 || id.indexOf("swear") !== -1 || id.indexOf("chosen") !== -1) {
            animClass = "anim-phoenix";
        } else if (id.indexOf("crown") !== -1 || id.indexOf("sovereign") !== -1 || id.indexOf("500") !== -1) {
            animClass = "anim-crown";
        } else if (id.indexOf("time") !== -1 || id.indexOf("clock") !== -1 || id.indexOf("chronos") !== -1 || id.indexOf("procrastinator") !== -1) {
            animClass = "anim-clockwork";
        } else if (id.indexOf("brain") !== -1 || id.indexOf("intelligence") !== -1 || id.indexOf("machine") !== -1 || id.indexOf("singularity") !== -1 || id.indexOf("prompt") !== -1 || id.indexOf("logic") !== -1) {
            animClass = "anim-brain";
        } else if (id.indexOf("sword") !== -1 || id.indexOf("blade") !== -1 || id.indexOf("unbreakable") !== -1 || id.indexOf("untouchable") !== -1 || id.indexOf("unlocker") !== -1 || id.indexOf("assassin") !== -1) {
            animClass = "anim-blade";
        } else if (id.indexOf("star") !== -1 || id.indexOf("night") !== -1 || id.indexOf("infinity") !== -1 || id.indexOf("ordinary") !== -1) {
            animClass = "anim-celestial";
        }

        modalImg.classList.add(animClass);
        if (modalShockwave) modalShockwave.classList.add("animating");
        if (modalRays) modalRays.classList.add("animating");

        if (isLegendary && modalCard) {
            modalCard.classList.add("is-legendary-coronation");
        }

        // Particle explosion centered on the modal stage
        if (canvas) {
            resizeCanvas();
            var rect = canvas.getBoundingClientRect();
            var originX = rect.width * 0.25;
            var originY = rect.height * 0.45;
            if (window.innerWidth <= 650) {
                originX = rect.width * 0.5;
                originY = rect.height * 0.3;
            }
            triggerParticles(originX, originY, currentBadgeData.id, currentBadgeData.rarity);
        }
    }

    // -------------------------------------------------------------------------
    // 5. Unacknowledged Achievement Detection & Toast Notification
    // -------------------------------------------------------------------------
    function checkNewUnlocks() {
        var SEEN_KEY = "solvestreak_seen_master_achievements_v2";
        var seen = {};
        try {
            seen = JSON.parse(localStorage.getItem(SEEN_KEY) || "{}");
        } catch (e) {
            seen = {};
        }

        var earnedCards = document.querySelectorAll(".achievement-card.is-earned");
        var newlyUnlocked = null;

        earnedCards.forEach(function (card) {
            var aid = card.getAttribute("data-achievement-id");
            if (!seen[aid]) {
                if (!newlyUnlocked) {
                    newlyUnlocked = card;
                }
                seen[aid] = true;
            }
        });

        try {
            localStorage.setItem(SEEN_KEY, JSON.stringify(seen));
        } catch (e) {}

        // If an unacknowledged achievement exists, trigger the celebratory toast!
        if (newlyUnlocked) {
            var name = newlyUnlocked.getAttribute("data-achievement-name");
            var sub = newlyUnlocked.getAttribute("data-achievement-subtitle");
            var svg = newlyUnlocked.getAttribute("data-achievement-svg");
            showToast(name, sub, svg);
        }
    }

    function showToast(name, subtitle, svg) {
        var toast = document.getElementById("achievement-toast");
        if (!toast) return;

        var img = document.getElementById("toast-img");
        var title = document.getElementById("toast-title");
        var sub = document.getElementById("toast-sub");
        var closeBtn = document.getElementById("toast-close-btn");

        if (img) img.src = "/static/badges/" + svg;
        if (title) title.textContent = name;
        if (sub) sub.textContent = subtitle;

        toast.hidden = false;
        toast.classList.add("is-visible");

        if (closeBtn) {
            closeBtn.onclick = function () {
                toast.classList.remove("is-visible");
                setTimeout(function () { toast.hidden = true; }, 300);
            };
        }

        setTimeout(function () {
            if (toast.classList.contains("is-visible")) {
                toast.classList.remove("is-visible");
                setTimeout(function () { toast.hidden = true; }, 300);
            }
        }, 5000);
    }

    // -------------------------------------------------------------------------
    // 6. Initialization on DOM Load
    // -------------------------------------------------------------------------
    document.addEventListener("DOMContentLoaded", function () {
        initCanvas();
        initCardTilt();
        initFilters();
        initModal();
        checkNewUnlocks();
    });

    window.addEventListener("resize", function () {
        resizeCanvas();
    });
})();