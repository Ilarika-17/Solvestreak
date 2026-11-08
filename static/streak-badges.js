/**
 * Solvestreak -- Luxury Achievement Streak Badges & Interactive Trophy System
 * Supports 3D Tilt, Real-time Specular Glint, Milestone Inspection & Celebratory Unlocks.
 */
(function () {
    "use strict";

    // -------------------------------------------------------------------------
    // 1. Particle Canvas System for Milestone Unlocks
    // -------------------------------------------------------------------------
    var canvas = null;
    var ctx = null;
    var particles = [];
    var animFrameId = null;

    function initCanvas() {
        canvas = document.getElementById("badge-particle-canvas");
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

    function createParticles(originX, originY, tier, is500) {
        if (!canvas || !ctx) return;
        particles = [];
        var count = is500 ? 110 : 60;

        // Tier-specific particle colors
        var colors = ["#FFD700", "#FFA500", "#FFE885", "#FFFFFF"];
        if (tier === "bronze") {
            colors = ["#C87A38", "#FFB366", "#FF9900", "#FFE0B2", "#FFFFFF"];
        } else if (tier === "silver") {
            colors = ["#DCE5ED", "#FFB300", "#FFFFFF", "#A4B5C6", "#FFE57F"];
        } else if (tier === "gold") {
            colors = ["#FFD700", "#FFF4B8", "#E5BE53", "#D4A32A", "#FFFFFF"];
        } else if (tier === "obsidian") {
            colors = ["#00F0FF", "#7C3AED", "#FFFFFF", "#C2CFDD", "#38BDF8"];
        } else if (tier === "legendary") {
            colors = ["#FFD700", "#EC4899", "#8B5CF6", "#00F0FF", "#FFFFFF", "#FFF2A8"];
        }

        for (var i = 0; i < count; i++) {
            var angle = Math.random() * Math.PI * 2;
            var speed = Math.random() * (is500 ? 7 : 5) + 1.5;
            var size = Math.random() * (is500 ? 4.5 : 3.5) + 1.2;
            var shape = is500 && Math.random() > 0.4 ? "diamond" : (Math.random() > 0.7 ? "star" : "circle");

            particles.push({
                x: originX,
                y: originY,
                vx: Math.cos(angle) * speed,
                vy: Math.sin(angle) * speed - (is500 ? 1.5 : 0.8),
                size: size,
                color: colors[Math.floor(Math.random() * colors.length)],
                alpha: 1,
                decay: Math.random() * 0.015 + 0.012,
                rotation: Math.random() * Math.PI * 2,
                vRot: (Math.random() - 0.5) * 0.1,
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
            p.vy += 0.12; // gravity
            p.vx *= 0.98;
            p.alpha -= p.decay;
            p.rotation += p.vRot;

            ctx.save();
            ctx.globalAlpha = Math.max(0, p.alpha);
            ctx.translate(p.x, p.y);
            ctx.rotate(p.rotation);
            ctx.fillStyle = p.color;

            if (p.shape === "diamond") {
                ctx.beginPath();
                ctx.moveTo(0, -p.size * 1.5);
                ctx.lineTo(p.size, 0);
                ctx.lineTo(0, p.size * 1.5);
                ctx.lineTo(-p.size, 0);
                ctx.closePath();
                ctx.fill();
            } else if (p.shape === "star") {
                ctx.beginPath();
                for (var s = 0; s < 4; s++) {
                    ctx.rotate(Math.PI / 2);
                    ctx.lineTo(0, -p.size * 1.8);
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
    // 2. 3D Card Hover Tilt Effect
    // -------------------------------------------------------------------------
    var MAX_TILT = 5.5; // degrees

    function initCardTilt() {
        var cards = document.querySelectorAll(".streak-trophy-card");
        cards.forEach(function (card) {
            card.addEventListener("mousemove", function (e) {
                var rect = card.getBoundingClientRect();
                var x = e.clientX - rect.left;
                var y = e.clientY - rect.top;
                var nx = (x / rect.width) - 0.5;
                var ny = (y / rect.height) - 0.5;

                card.style.setProperty("--tilt-y", (nx * 2 * MAX_TILT).toFixed(2) + "deg");
                card.style.setProperty("--tilt-x", (ny * -2 * MAX_TILT).toFixed(2) + "deg");
            });

            card.addEventListener("mouseleave", function () {
                card.style.setProperty("--tilt-x", "0deg");
                card.style.setProperty("--tilt-y", "0deg");
            });
        });
    }

    // -------------------------------------------------------------------------
    // 3. Medal Inspection Modal & Unlock Trigger
    // -------------------------------------------------------------------------
    var modalBackdrop = null;
    var modalCloseBtn = null;
    var btnCloseModal = null;
    var btnPlayUnlock = null;
    var modalImg = null;
    var modalStage = null;
    var modalShockwave = null;
    var modalRays = null;
    var modalPill = null;
    var modalTitle = null;
    var modalTagline = null;
    var modalDesc = null;
    var modalStatus = null;
    var modalTarget = null;
    var currentBadgeData = null;

    function initModal() {
        modalBackdrop = document.getElementById("badge-modal");
        if (!modalBackdrop) return;

        modalCloseBtn = document.getElementById("badge-modal-close");
        btnCloseModal = document.getElementById("btn-close-modal");
        btnPlayUnlock = document.getElementById("btn-play-unlock");
        modalImg = document.getElementById("badge-modal-img");
        modalStage = document.getElementById("badge-modal-stage");
        modalShockwave = document.getElementById("badge-modal-shockwave");
        modalRays = document.getElementById("badge-modal-rays");
        modalPill = document.getElementById("badge-modal-pill");
        modalTitle = document.getElementById("badge-modal-title");
        modalTagline = document.getElementById("badge-modal-tagline");
        modalDesc = document.getElementById("badge-modal-desc");
        modalStatus = document.getElementById("badge-modal-status");
        modalTarget = document.getElementById("badge-modal-target");

        // Close listeners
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

        // Stage 3D tilt tracking in modal
        if (modalStage && modalImg) {
            modalStage.addEventListener("mousemove", function (e) {
                var rect = modalStage.getBoundingClientRect();
                var nx = ((e.clientX - rect.left) / rect.width) - 0.5;
                var ny = ((e.clientY - rect.top) / rect.height) - 0.5;
                modalImg.style.setProperty("--m-tilt-y", (nx * 18).toFixed(2) + "deg");
                modalImg.style.setProperty("--m-tilt-x", (ny * -18).toFixed(2) + "deg");
            });

            modalStage.addEventListener("mouseleave", function () {
                modalImg.style.setProperty("--m-tilt-x", "0deg");
                modalImg.style.setProperty("--m-tilt-y", "0deg");
            });
        }

        // Card click listeners
        var cards = document.querySelectorAll(".streak-trophy-card");
        cards.forEach(function (card) {
            card.addEventListener("click", function (e) {
                // If clicked an inner button or card
                openModalFromCard(card);
            });

            card.addEventListener("keydown", function (e) {
                if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    openModalFromCard(card);
                }
            });
        });

        // Unlock Animation Button Trigger
        if (btnPlayUnlock) {
            btnPlayUnlock.addEventListener("click", function () {
                triggerUnlockAnimation();
            });
        }
    }

    function openModalFromCard(card) {
        if (!card) return;
        var data = {
            days: card.getAttribute("data-badge-days"),
            svg: card.getAttribute("data-badge-svg"),
            title: card.getAttribute("data-badge-title"),
            tagline: card.getAttribute("data-badge-tagline"),
            tier: card.getAttribute("data-badge-tier"),
            earned: card.getAttribute("data-badge-earned") === "true",
            earnedDate: card.getAttribute("data-badge-earned-date"),
            daysLeft: card.getAttribute("data-badge-days-left"),
            progress: card.getAttribute("data-badge-progress"),
            desc: card.getAttribute("data-badge-desc")
        };
        openModalWithData(data);
    }

    function openModalWithData(data) {
        currentBadgeData = data;
        if (!modalBackdrop) return;

        // Set Image (prefer an explicit svg filename when the card provides one,
        // falling back to the day-number convention used by the streak medals)
        modalImg.src = "/static/badges/" + (data.svg || ("badge-" + data.days + ".svg"));
        modalImg.alt = data.title + " Medal";

        // Set Texts
        modalPill.textContent = data.tier.toUpperCase() + " • " + data.days + " DAYS";
        modalTitle.textContent = data.title;
        modalTagline.textContent = data.tagline;
        modalDesc.textContent = data.desc;

        if (data.earned) {
            modalStatus.textContent = "Unlocked (" + (data.earnedDate || "Earned") + ")";
            modalStatus.style.color = "#059669";
        } else {
            modalStatus.textContent = "Locked (" + data.daysLeft + " days to go)";
            modalStatus.style.color = "var(--muted)";
        }

        modalTarget.textContent = data.days + " Days Streak";

        // Open modal
        modalBackdrop.classList.add("is-open");
        modalBackdrop.setAttribute("aria-hidden", "false");
        document.body.style.overflow = "hidden";

        // Re-create lucide icons inside modal if needed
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

        // Reset any running unlock animations
        if (modalShockwave) modalShockwave.classList.remove("animating");
        if (modalRays) modalRays.classList.remove("animating");
        if (modalImg) modalImg.classList.remove("is-unlocking");
        var modalCard = document.getElementById("badge-modal-card");
        if (modalCard) modalCard.classList.remove("is-legendary-unlock");
        if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
    }

    function triggerUnlockAnimation() {
        if (!modalImg || !currentBadgeData) return;

        var is500 = currentBadgeData.days === "500";
        var tier = currentBadgeData.tier;

        // Restart animations
        modalImg.classList.remove("is-unlocking");
        if (modalShockwave) modalShockwave.classList.remove("animating");
        if (modalRays) modalRays.classList.remove("animating");
        var modalCard = document.getElementById("badge-modal-card");
        if (modalCard) modalCard.classList.remove("is-legendary-unlock");

        void modalImg.offsetWidth; // trigger reflow

        modalImg.classList.add("is-unlocking");
        if (modalShockwave) modalShockwave.classList.add("animating");
        if (modalRays) modalRays.classList.add("animating");

        if (is500 && modalCard) {
            modalCard.classList.add("is-legendary-unlock");
        }

        // Particle explosion centered on the modal stage
        if (canvas) {
            resizeCanvas();
            var rect = canvas.getBoundingClientRect();
            var originX = rect.width * 0.25; // around the modal stage position
            var originY = rect.height * 0.45;
            if (window.innerWidth <= 650) {
                originX = rect.width * 0.5;
                originY = rect.height * 0.3;
            }
            createParticles(originX, originY, tier, is500);
        }
    }

    // -------------------------------------------------------------------------
    // 4. Automatic Unacknowledged Milestone Detection
    // -------------------------------------------------------------------------
    function checkNewUnlocks() {
        var SEEN_KEY = "solvestreak_seen_badges";
        var seen = {};
        try {
            seen = JSON.parse(localStorage.getItem(SEEN_KEY) || "{}");
        } catch (e) {
            seen = {};
        }

        var cards = document.querySelectorAll(".streak-trophy-card.is-earned");
        var newlyUnlocked = null;

        cards.forEach(function (card) {
            var days = card.getAttribute("data-badge-days");
            if (!seen[days]) {
                if (!newlyUnlocked) {
                    newlyUnlocked = card;
                }
                seen[days] = true;
            }
        });

        try {
            localStorage.setItem(SEEN_KEY, JSON.stringify(seen));
        } catch (e) {}

        // If a newly unlocked badge was found, pop open the celebratory modal!
        if (newlyUnlocked) {
            setTimeout(function () {
                openModalFromCard(newlyUnlocked);
                setTimeout(function () {
                    triggerUnlockAnimation();
                }, 400);
            }, 600);
        }
    }

    // -------------------------------------------------------------------------
    // Initialization
    // -------------------------------------------------------------------------
    function init() {
        initCanvas();
        initCardTilt();
        initModal();
        checkNewUnlocks();

        window.addEventListener("resize", resizeCanvas);
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", init);
    } else {
        init();
    }
})();
