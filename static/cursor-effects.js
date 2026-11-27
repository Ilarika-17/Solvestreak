/**
 * ============================================================================
 * Solvestreak -- Premium 18-Effect Cursor Customization System
 * ============================================================================
 * Features:
 * - 18 distinct, beautifully crafted cursor effects + clear disable state
 * - Real-time customizable: Trail Intensity, Trail Size, Speed, Density, Click Effect
 * - Full theme integration: auto-derives colors from active theme & palette in
 *   both light and dark modes with live MutationObserver updates (no refresh)
 * - Animated live previews inside every card with IntersectionObserver optimization
 * - Hover preview support on cards
 * - Zero interference with clicks/inputs/scrolling (pointer-events: none)
 * - Persistent preferences via localStorage (survives page nav, reload, restart)
 * - Respects prefers-reduced-motion
 * ============================================================================
 */
(function () {
    "use strict";

    var STORAGE_KEY = "solvestreak-cursor-settings";

    var DEFAULT_SETTINGS = {
        enabled: true,
        selectedEffect: "pixel-disintegration",
        intensity: "medium",  // low, medium, high
        size: "small",        // small, medium, large
        speed: "normal",      // slow, normal, fast
        density: "low",       // low, medium, high
        clickEffect: true     // true, false
    };

    // Control Multipliers
    var INTENSITY_MAP = {
        low:    { alpha: 0.45, blur: 0.55, brightness: 0.7 },
        medium: { alpha: 0.82, blur: 1.0,  brightness: 1.0 },
        high:   { alpha: 1.0,  blur: 1.6,  brightness: 1.35 }
    };

    var SIZE_MAP = {
        small:  0.65,
        medium: 1.0,
        large:  1.45
    };

    var SPEED_MAP = {
        slow:   0.65,
        normal: 1.0,
        fast:   1.55
    };

    var DENSITY_MAP = {
        low:    0.5,
        medium: 1.0,
        high:   1.85
    };

    // Color Utilities
    function parseColor(str) {
        if (!str) return { r: 217, g: 79, b: 135 };
        str = str.trim();
        if (str.charAt(0) === "#") {
            var hex = str.slice(1);
            if (hex.length === 3) {
                hex = hex[0] + hex[0] + hex[1] + hex[1] + hex[2] + hex[2];
            }
            var num = parseInt(hex, 16);
            if (!isNaN(num)) {
                return {
                    r: (num >> 16) & 255,
                    g: (num >> 8) & 255,
                    b: num & 255
                };
            }
        }
        var match = str.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/i);
        if (match) {
            return {
                r: parseInt(match[1], 10),
                g: parseInt(match[2], 10),
                b: parseInt(match[3], 10)
            };
        }
        return { r: 217, g: 79, b: 135 };
    }

    function rgba(c, a) {
        var alpha = Math.max(0, Math.min(1, a));
        return "rgba(" + c.r + "," + c.g + "," + c.b + "," + alpha + ")";
    }

    function mixColors(c1, c2, t) {
        return {
            r: Math.round(c1.r + (c2.r - c1.r) * t),
            g: Math.round(c1.g + (c2.g - c1.g) * t),
            b: Math.round(c1.b + (c2.b - c1.b) * t)
        };
    }

    // Active Theme Palette Reader
    function ThemeManager() {
        this.colors = {};
        this.isDark = true;
        this.refresh();
    }

    ThemeManager.prototype.refresh = function () {
        var root = document.documentElement;
        var style = window.getComputedStyle(root);
        this.isDark = root.getAttribute("data-theme") === "dark";

        var accentRaw   = style.getPropertyValue("--accent-strong").trim() || style.getPropertyValue("--accent").trim() || "#D94F87";
        var primaryRaw  = style.getPropertyValue("--raspberry").trim() || style.getPropertyValue("--accent").trim() || accentRaw;
        var secondaryRaw= style.getPropertyValue("--berry").trim() || style.getPropertyValue("--accent-hover").trim() || "#942D5B";
        var tertiaryRaw = style.getPropertyValue("--candy-pink").trim() || style.getPropertyValue("--accent-soft").trim() || "#F29DBD";
        var blossomRaw  = style.getPropertyValue("--cherry-blossom").trim() || "#F8D5E3";
        var textRaw     = style.getPropertyValue("--text").trim() || (this.isDark ? "#F8D5E3" : "#351326");

        this.colors = {
            accent:    parseColor(accentRaw),
            primary:   parseColor(primaryRaw),
            secondary: parseColor(secondaryRaw),
            tertiary:  parseColor(tertiaryRaw),
            blossom:   parseColor(blossomRaw),
            text:      parseColor(textRaw),
            white:     { r: 255, g: 255, b: 255 },
            highlight: this.isDark ? { r: 255, g: 255, b: 255 } : parseColor(textRaw)
        };
    };

    // Particle and Trail Pools / State
    function CursorEngine() {
        this.theme = new ThemeManager();
        this.settings = this.loadSettings();
        this.hoverPreviewEffect = null;

        this.canvas = null;
        this.ctx = null;
        this.width = window.innerWidth;
        this.height = window.innerHeight;

        this.mouse = {
            x: -1000,
            y: -1000,
            prevX: -1000,
            prevY: -1000,
            targetX: -1000,
            targetY: -1000,
            speed: 0,
            active: false,
            lastMoveTime: 0
        };

        // Shared pools & queues for all 18 effects
        this.trailPoints = [];
        this.particles = [];
        this.clickBursts = [];
        this.waves = [];
        this.liquidNodes = [];
        this.electricBolts = [];
        this.glitchFragments = [];

        // Easing follower for spotlights & glow
        this.smoothFollower = { x: -1000, y: -1000, vx: 0, vy: 0 };

        this.rafId = null;
        this.isRunning = false;
        this.reducedMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

        this.initDOM();
        this.initEvents();
        this.initLiquidNodes();
        this.updateRunningState();
    }

    CursorEngine.prototype.loadSettings = function () {
        try {
            var raw = localStorage.getItem(STORAGE_KEY);
            if (raw) {
                var parsed = JSON.parse(raw);
                return Object.assign({}, DEFAULT_SETTINGS, parsed);
            }
        } catch (e) {}
        return Object.assign({}, DEFAULT_SETTINGS);
    };

    CursorEngine.prototype.saveSettings = function () {
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(this.settings));
        } catch (e) {}
    };

    CursorEngine.prototype.getActiveEffectId = function () {
        if (this.hoverPreviewEffect) {
            return this.hoverPreviewEffect;
        }
        if (!this.settings.enabled || this.settings.selectedEffect === "disabled") {
            return "disabled";
        }
        return this.settings.selectedEffect;
    };

    CursorEngine.prototype.initDOM = function () {
        var existing = document.getElementById("solvestreak-cursor-canvas");
        if (existing) {
            this.canvas = existing;
        } else {
            this.canvas = document.createElement("canvas");
            this.canvas.id = "solvestreak-cursor-canvas";
            this.canvas.setAttribute("aria-hidden", "true");
            document.body.appendChild(this.canvas);
        }
        this.ctx = this.canvas.getContext("2d", { alpha: true });
        this.resize();
    };

    CursorEngine.prototype.resize = function () {
        this.width = window.innerWidth;
        this.height = window.innerHeight;
        if (this.canvas) {
            this.canvas.width = this.width;
            this.canvas.height = this.height;
        }
    };

    CursorEngine.prototype.initLiquidNodes = function () {
        this.liquidNodes = [];
        for (var i = 0; i < 14; i++) {
            this.liquidNodes.push({
                x: -1000,
                y: -1000,
                vx: 0,
                vy: 0,
                radius: 18 - i * 1.05
            });
        }
    };

    CursorEngine.prototype.initEvents = function () {
        var self = this;

        window.addEventListener("resize", function () {
            self.resize();
        }, { passive: true });

        // Pointer movements
        var onMove = function (e) {
            var x = e.clientX;
            var y = e.clientY;

            if (!self.mouse.active) {
                self.mouse.active = true;
                self.mouse.prevX = x;
                self.mouse.prevY = y;
                self.smoothFollower.x = x;
                self.smoothFollower.y = y;
                for (var i = 0; i < self.liquidNodes.length; i++) {
                    self.liquidNodes[i].x = x;
                    self.liquidNodes[i].y = y;
                }
            }

            var dx = x - (self.mouse.x === -1000 ? x : self.mouse.x);
            var dy = y - (self.mouse.y === -1000 ? y : self.mouse.y);
            self.mouse.speed = Math.sqrt(dx * dx + dy * dy);

            self.mouse.prevX = self.mouse.x;
            self.mouse.prevY = self.mouse.y;
            self.mouse.x = x;
            self.mouse.y = y;
            self.mouse.lastMoveTime = performance.now();

            self.onCursorMove(x, y, dx, dy, self.mouse.speed);
        };

        window.addEventListener("pointermove", onMove, { passive: true });
        window.addEventListener("mousemove", onMove, { passive: true });

        window.addEventListener("pointerdown", function (e) {
            if (self.settings.clickEffect && !e._solvestreakClickEffectHandled) {
                self.triggerClickEffect(e.clientX, e.clientY);
            }
        }, { passive: true });

        document.addEventListener("mouseleave", function () {
            self.mouse.active = false;
        });

        // Theme attribute observer on <html>
        var observer = new MutationObserver(function (mutations) {
            for (var i = 0; i < mutations.length; i++) {
                var attr = mutations[i].attributeName;
                if (attr === "data-theme" || attr === "data-palette") {
                    self.theme.refresh();
                    if (window.CursorSettingsUI) {
                        window.CursorSettingsUI.refreshPreviewsTheme();
                    }
                }
            }
        });
        observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "data-palette"] });

        // Visibility change to conserve performance
        document.addEventListener("visibilitychange", function () {
            if (document.hidden) {
                self.stopLoop();
            } else {
                self.updateRunningState();
            }
        });
    };

    CursorEngine.prototype.updateRunningState = function () {
        var effect = this.getActiveEffectId();
        if (effect === "disabled") {
            if (this.ctx && this.canvas) {
                this.ctx.clearRect(0, 0, this.width, this.height);
            }
            this.stopLoop();
        } else {
            this.startLoop();
        }
    };

    CursorEngine.prototype.startLoop = function () {
        if (this.isRunning) return;
        this.isRunning = true;
        var self = this;
        var lastTime = performance.now();

        function step(now) {
            if (!self.isRunning) return;
            var dt = Math.min((now - lastTime) / 1000, 0.1);
            lastTime = now;

            self.renderFrame(dt, now);
            self.rafId = requestAnimationFrame(step);
        }
        this.rafId = requestAnimationFrame(step);
    };

    CursorEngine.prototype.stopLoop = function () {
        this.isRunning = false;
        if (this.rafId) {
            cancelAnimationFrame(this.rafId);
            this.rafId = null;
        }
    };

    // Interpolation & Emission on movement
    CursorEngine.prototype.onCursorMove = function (x, y, dx, dy, speed) {
        var effect = this.getActiveEffectId();
        if (effect === "disabled" || !this.mouse.active) return;

        var sizeMult = SIZE_MAP[this.settings.size] || 1.0;
        var speedMult = SPEED_MAP[this.settings.speed] || 1.0;
        var densityMult = DENSITY_MAP[this.settings.density] || 1.0;
        var intensity = INTENSITY_MAP[this.settings.intensity] || INTENSITY_MAP.medium;

        // Trail point recording for trail-based effects
        this.trailPoints.unshift({
            x: x,
            y: y,
            time: performance.now(),
            age: 0,
            maxAge: (effect === "comet-trail" ? 420 : 350) / speedMult,
            speed: speed
        });
        if (this.trailPoints.length > 45) {
            this.trailPoints.pop();
        }

        // Sub-interpolation count based on movement distance
        var dist = Math.sqrt(dx * dx + dy * dy);
        var steps = Math.min(Math.max(Math.floor(dist / 8), 1), 6);

        for (var s = 0; s < steps; s++) {
            var t = s / steps;
            var ix = this.mouse.prevX + dx * t;
            var iy = this.mouse.prevY + dy * t;

            switch (effect) {
                case "sparkle-trail":
                    if (Math.random() < 0.65 * densityMult) {
                        var angle = Math.random() * Math.PI * 2;
                        var spd = (Math.random() * 28 + 12) * speedMult;
                        this.particles.push({
                            type: "sparkle",
                            x: ix + (Math.random() - 0.5) * 8 * sizeMult,
                            y: iy + (Math.random() - 0.5) * 8 * sizeMult,
                            vx: Math.cos(angle) * spd,
                            vy: Math.sin(angle) * spd,
                            size: (Math.random() * 8 + 6) * sizeMult,
                            rotation: Math.random() * Math.PI,
                            rotSpeed: (Math.random() - 0.5) * 8 * speedMult,
                            twinklePhase: Math.random() * Math.PI * 2,
                            twinkleSpeed: (Math.random() * 6 + 4) * speedMult,
                            life: 0,
                            maxLife: (Math.random() * 0.45 + 0.35) / speedMult,
                            colorVariant: Math.random()
                        });
                    }
                    break;

                case "dust-particles":
                    if (Math.random() < 0.85 * densityMult) {
                        this.particles.push({
                            type: "dust",
                            x: ix + (Math.random() - 0.5) * 14 * sizeMult,
                            y: iy + (Math.random() - 0.5) * 14 * sizeMult,
                            vx: ((Math.random() - 0.5) * 18 + dx * 0.05) * speedMult,
                            vy: ((Math.random() - 0.5) * 18 - 8) * speedMult, // slight buoyancy
                            radius: (Math.random() * 2.8 + 1.2) * sizeMult,
                            life: 0,
                            maxLife: (Math.random() * 0.8 + 0.5) / speedMult,
                            alpha: (Math.random() * 0.4 + 0.4) * intensity.alpha
                        });
                    }
                    break;

                case "energy-wave":
                    if (speed > 5 && Math.random() < 0.32 * densityMult) {
                        this.waves.push({
                            x: ix,
                            y: iy,
                            radius: 4 * sizeMult,
                            maxRadius: (Math.random() * 25 + 35) * sizeMult,
                            life: 0,
                            maxLife: 0.55 / speedMult,
                            opacity: 0.9 * intensity.alpha
                        });
                    }
                    break;

                case "electric-trail":
                    if (Math.random() < 0.45 * densityMult) {
                        this.createElectricBolt(ix, iy, dx, dy, sizeMult, speedMult);
                    }
                    if (Math.random() < 0.5 * densityMult) {
                        var eAngle = Math.random() * Math.PI * 2;
                        var eSpd = (Math.random() * 70 + 40) * speedMult;
                        this.particles.push({
                            type: "electric-spark",
                            x: ix,
                            y: iy,
                            vx: Math.cos(eAngle) * eSpd,
                            vy: Math.sin(eAngle) * eSpd,
                            size: (Math.random() * 3 + 1.5) * sizeMult,
                            life: 0,
                            maxLife: (Math.random() * 0.25 + 0.15) / speedMult
                        });
                    }
                    break;

                case "sprinkles":
                    if (Math.random() < 0.75 * densityMult) {
                        var sprAngle = Math.random() * Math.PI * 2;
                        var sprSpd = (Math.random() * 55 + 25) * speedMult;
                        var shapes = ["circle", "rect", "pill", "star"];
                        this.particles.push({
                            type: "sprinkle",
                            shape: shapes[Math.floor(Math.random() * shapes.length)],
                            x: ix,
                            y: iy,
                            vx: Math.cos(sprAngle) * sprSpd + dx * 0.15,
                            vy: Math.sin(sprAngle) * sprSpd + dy * 0.15 + 20, // gentle gravity
                            angle: Math.random() * Math.PI * 2,
                            vAngle: (Math.random() - 0.5) * 12 * speedMult,
                            flip: Math.random() * Math.PI,
                            vFlip: (Math.random() * 8 + 4) * speedMult,
                            size: (Math.random() * 5 + 4) * sizeMult,
                            colorType: Math.floor(Math.random() * 4),
                            life: 0,
                            maxLife: (Math.random() * 0.65 + 0.45) / speedMult
                        });
                    }
                    break;

                case "mystic-runes":
                    if (Math.random() < 0.28 * densityMult) {
                        var runes = ["ᚠ", "ᚢ", "ᚦ", "ᚨ", "ᚱ", "ᚲ", "ᚷ", "ᚹ", "ᛟ", "✧", "✦", "ᛉ", "ᛊ", "ᛏ", "ᛞ", "ᛖ", "ᛗ", "ᛚ"];
                        this.particles.push({
                            type: "rune",
                            char: runes[Math.floor(Math.random() * runes.length)],
                            x: ix + (Math.random() - 0.5) * 14 * sizeMult,
                            y: iy + (Math.random() - 0.5) * 14 * sizeMult,
                            vx: (Math.random() - 0.5) * 15 * speedMult,
                            vy: -(Math.random() * 22 + 10) * speedMult, // floats upward
                            angle: (Math.random() - 0.5) * 0.6,
                            vAngle: (Math.random() - 0.5) * 1.5 * speedMult,
                            size: (Math.random() * 6 + 14) * sizeMult,
                            life: 0,
                            maxLife: (Math.random() * 0.65 + 0.5) / speedMult
                        });
                    }
                    break;

                case "bubble-trail":
                    if (Math.random() < 0.48 * densityMult) {
                        this.particles.push({
                            type: "bubble",
                            x: ix + (Math.random() - 0.5) * 12 * sizeMult,
                            y: iy + (Math.random() - 0.5) * 12 * sizeMult,
                            vx: (Math.random() - 0.5) * 20 * speedMult,
                            vy: -(Math.random() * 35 + 20) * speedMult, // buoyant float up
                            radius: (Math.random() * 12 + 5) * sizeMult,
                            wobblePhase: Math.random() * Math.PI * 2,
                            wobbleSpeed: (Math.random() * 6 + 3) * speedMult,
                            life: 0,
                            maxLife: (Math.random() * 0.75 + 0.55) / speedMult
                        });
                    }
                    break;

                case "smoke-trail":
                    if (Math.random() < 0.55 * densityMult) {
                        this.particles.push({
                            type: "smoke",
                            x: ix + (Math.random() - 0.5) * 8 * sizeMult,
                            y: iy + (Math.random() - 0.5) * 8 * sizeMult,
                            vx: (Math.random() - 0.5) * 16 * speedMult,
                            vy: -(Math.random() * 24 + 8) * speedMult,
                            radius: (Math.random() * 6 + 7) * sizeMult,
                            angle: Math.random() * Math.PI * 2,
                            vAngle: (Math.random() - 0.5) * 3 * speedMult,
                            life: 0,
                            maxLife: (Math.random() * 0.8 + 0.6) / speedMult
                        });
                    }
                    break;

                case "pixel-disintegration":
                    if (Math.random() < 0.8 * densityMult) {
                        var pAngle = Math.random() * Math.PI * 2;
                        var pSpd = (Math.random() * 60 + 20) * speedMult;
                        this.particles.push({
                            type: "pixel",
                            x: ix + (Math.random() - 0.5) * 6 * sizeMult,
                            y: iy + (Math.random() - 0.5) * 6 * sizeMult,
                            vx: Math.cos(pAngle) * pSpd,
                            vy: Math.sin(pAngle) * pSpd,
                            size: Math.round((Math.random() * 3 + 3) * sizeMult),
                            life: 0,
                            maxLife: (Math.random() * 0.5 + 0.35) / speedMult
                        });
                    }
                    break;

                case "glitch-trail":
                    if (Math.random() < 0.45 * densityMult) {
                        this.glitchFragments.push({
                            x: ix + (Math.random() - 0.5) * 35 * sizeMult,
                            y: iy + (Math.random() - 0.5) * 20 * sizeMult,
                            width: (Math.random() * 38 + 12) * sizeMult,
                            height: (Math.random() * 3 + 1.5) * sizeMult,
                            rgbOffset: (Math.random() * 6 + 2) * sizeMult,
                            life: 0,
                            maxLife: (Math.random() * 0.22 + 0.12) / speedMult,
                            variant: Math.random()
                        });
                    }
                    break;
            }
        }
    };

    CursorEngine.prototype.createElectricBolt = function (x, y, dx, dy, sizeMult, speedMult) {
        var len = (Math.random() * 40 + 20) * sizeMult;
        var angle = Math.atan2(dy, dx) + Math.PI + (Math.random() - 0.5) * 1.2;
        var endX = x + Math.cos(angle) * len;
        var endY = y + Math.sin(angle) * len;

        var points = [{ x: x, y: y }, { x: endX, y: endY }];
        // Subdivide points with displacement
        for (var pass = 0; pass < 2; pass++) {
            var next = [];
            for (var i = 0; i < points.length - 1; i++) {
                var p1 = points[i];
                var p2 = points[i + 1];
                var mx = (p1.x + p2.x) / 2 + (Math.random() - 0.5) * (len / (pass + 2));
                var my = (p1.y + p2.y) / 2 + (Math.random() - 0.5) * (len / (pass + 2));
                next.push(p1);
                next.push({ x: mx, y: my });
            }
            next.push(points[points.length - 1]);
            points = next;
        }

        this.electricBolts.push({
            points: points,
            life: 0,
            maxLife: (Math.random() * 0.18 + 0.1) / speedMult
        });
    };

    // Click Animations
    CursorEngine.prototype.triggerClickEffect = function (x, y) {
        var effect = this.getActiveEffectId();
        if (effect === "disabled") return;

        var sizeMult = SIZE_MAP[this.settings.size] || 1.0;
        var intensity = INTENSITY_MAP[this.settings.intensity] || INTENSITY_MAP.medium;
        var theme = this.theme.colors;

        this.clickBursts.push({
            x: x,
            y: y,
            effect: effect,
            life: 0,
            maxLife: 0.65,
            sizeMult: sizeMult,
            intensity: intensity
        });

        // Complementary particle spray on click
        var count = Math.round(14 * (DENSITY_MAP[this.settings.density] || 1.0));
        for (var i = 0; i < count; i++) {
            var angle = (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.3;
            var spd = Math.random() * 90 + 50;

            if (effect === "sparkle-trail" || effect === "sprinkles" || effect === "mystic-runes") {
                this.particles.push({
                    type: "sparkle",
                    x: x,
                    y: y,
                    vx: Math.cos(angle) * spd,
                    vy: Math.sin(angle) * spd,
                    size: (Math.random() * 10 + 6) * sizeMult,
                    rotation: Math.random() * Math.PI,
                    rotSpeed: (Math.random() - 0.5) * 10,
                    twinklePhase: Math.random() * Math.PI * 2,
                    twinkleSpeed: 8,
                    life: 0,
                    maxLife: 0.55,
                    colorVariant: Math.random()
                });
            } else if (effect === "bubble-trail") {
                this.particles.push({
                    type: "bubble",
                    x: x,
                    y: y,
                    vx: Math.cos(angle) * (spd * 0.8),
                    vy: Math.sin(angle) * (spd * 0.8) - 20,
                    radius: (Math.random() * 14 + 6) * sizeMult,
                    wobblePhase: Math.random() * Math.PI * 2,
                    wobbleSpeed: 6,
                    life: 0,
                    maxLife: 0.65
                });
            } else if (effect === "pixel-disintegration" || effect === "glitch-trail") {
                this.particles.push({
                    type: "pixel",
                    x: x,
                    y: y,
                    vx: Math.cos(angle) * spd * 1.4,
                    vy: Math.sin(angle) * spd * 1.4,
                    size: Math.round((Math.random() * 4 + 3) * sizeMult),
                    life: 0,
                    maxLife: 0.45
                });
            }
        }
    };

    // Main Canvas Render
    CursorEngine.prototype.renderFrame = function (dt, now) {
        var ctx = this.ctx;
        if (!ctx) return;

        ctx.clearRect(0, 0, this.width, this.height);

        var effect = this.getActiveEffectId();
        if (effect === "disabled") return;

        var sizeMult = SIZE_MAP[this.settings.size] || 1.0;
        var speedMult = SPEED_MAP[this.settings.speed] || 1.0;
        var intensity = INTENSITY_MAP[this.settings.intensity] || INTENSITY_MAP.medium;
        var theme = this.theme.colors;

        // Smooth follower lag for spotlights & halo
        var followFactor = Math.min(1.0, 18 * dt * speedMult);
        if (this.mouse.active) {
            this.smoothFollower.x += (this.mouse.x - this.smoothFollower.x) * followFactor;
            this.smoothFollower.y += (this.mouse.y - this.smoothFollower.y) * followFactor;
        }

        // Update liquid nodes spring physics
        if (effect === "liquid-trail") {
            if (this.mouse.active) {
                this.liquidNodes[0].x = this.mouse.x;
                this.liquidNodes[0].y = this.mouse.y;
            }
            for (var li = 1; li < this.liquidNodes.length; li++) {
                var prev = this.liquidNodes[li - 1];
                var cur = this.liquidNodes[li];
                var ldx = prev.x - cur.x;
                var ldy = prev.y - cur.y;
                cur.vx += ldx * 0.22 * speedMult;
                cur.vy += ldy * 0.22 * speedMult;
                cur.vx *= 0.68;
                cur.vy *= 0.68;
                cur.x += cur.vx;
                cur.y += cur.vy;
            }
        }

        // Update trail points
        for (var tp = this.trailPoints.length - 1; tp >= 0; tp--) {
            this.trailPoints[tp].age += dt * 1000;
            if (this.trailPoints[tp].age >= this.trailPoints[tp].maxAge) {
                this.trailPoints.splice(tp, 1);
            }
        }

        // Render Active Effect
        this.renderEffect(ctx, effect, this.mouse.x, this.mouse.y, sizeMult, speedMult, intensity, theme, now);

        // Update and Render Particles
        this.renderParticles(ctx, dt, sizeMult, speedMult, intensity, theme);

        // Update and Render Waves
        this.renderWaves(ctx, dt, intensity, theme);

        // Update and Render Electric Bolts
        this.renderElectricBolts(ctx, dt, intensity, theme);

        // Update and Render Glitch Fragments
        this.renderGlitchFragments(ctx, dt, intensity, theme);

        // Render Click Bursts
        this.renderClickBursts(ctx, dt, theme);
    };

    CursorEngine.prototype.renderEffect = function (ctx, effect, mx, my, sizeMult, speedMult, intensity, theme, now) {
        if (!this.mouse.active && (effect === "soft-spotlight" || effect === "cursor-halo" || effect === "mouse-glow" || effect === "ambient-glow")) {
            return;
        }

        var tSec = now * 0.001;

        switch (effect) {
            case "light-trail":
                this.drawLightTrail(ctx, sizeMult, intensity, theme);
                break;

            case "comet-trail":
                this.drawCometTrail(ctx, mx, my, sizeMult, intensity, theme);
                break;

            case "liquid-trail":
                this.drawLiquidTrail(ctx, sizeMult, intensity, theme);
                break;

            case "neon-glow-trail":
                this.drawNeonGlowTrail(ctx, sizeMult, intensity, theme);
                break;

            case "soft-spotlight":
                this.drawSoftSpotlight(ctx, this.smoothFollower.x, this.smoothFollower.y, sizeMult, intensity, theme);
                break;

            case "cursor-halo":
                this.drawCursorHalo(ctx, mx, my, sizeMult, intensity, theme, tSec);
                break;

            case "mouse-glow":
                this.drawMouseGlow(ctx, this.smoothFollower.x, this.smoothFollower.y, sizeMult, intensity, theme);
                break;

            case "ambient-glow":
                this.drawAmbientGlow(ctx, this.smoothFollower.x, this.smoothFollower.y, sizeMult, intensity, theme, tSec);
                break;
        }
    };

    // 1. Light Trail
    CursorEngine.prototype.drawLightTrail = function (ctx, sizeMult, intensity, theme) {
        if (this.trailPoints.length < 2) return;
        ctx.save();
        ctx.lineCap = "round";
        ctx.lineJoin = "round";

        // Outer glow pass
        ctx.shadowBlur = 18 * intensity.blur;
        ctx.shadowColor = rgba(theme.primary, 0.85);

        for (var i = 0; i < this.trailPoints.length - 1; i++) {
            var p1 = this.trailPoints[i];
            var p2 = this.trailPoints[i + 1];
            var progress = 1 - (p1.age / p1.maxAge);
            var alpha = progress * 0.75 * intensity.alpha;
            var w = (10 * progress + 2) * sizeMult;

            ctx.beginPath();
            ctx.moveTo(p1.x, p1.y);
            ctx.lineTo(p2.x, p2.y);
            ctx.strokeStyle = rgba(theme.accent, alpha);
            ctx.lineWidth = w;
            ctx.stroke();
        }

        // Inner filament core
        ctx.shadowBlur = 4;
        ctx.shadowColor = rgba(theme.highlight, 0.9);
        for (var j = 0; j < this.trailPoints.length - 1; j++) {
            var cp1 = this.trailPoints[j];
            var cp2 = this.trailPoints[j + 1];
            var cProg = 1 - (cp1.age / cp1.maxAge);
            var cAlpha = cProg * 0.95 * intensity.alpha;

            ctx.beginPath();
            ctx.moveTo(cp1.x, cp1.y);
            ctx.lineTo(cp2.x, cp2.y);
            ctx.strokeStyle = rgba(theme.highlight, cAlpha);
            ctx.lineWidth = Math.max(1.5, 2.8 * cProg * sizeMult);
            ctx.stroke();
        }
        ctx.restore();
    };

    // 4. Comet Trail
    CursorEngine.prototype.drawCometTrail = function (ctx, mx, my, sizeMult, intensity, theme) {
        ctx.save();
        if (this.trailPoints.length > 2) {
            ctx.lineCap = "round";
            ctx.lineJoin = "round";
            // Tapered luminous tail
            for (var i = 0; i < this.trailPoints.length - 1; i++) {
                var p1 = this.trailPoints[i];
                var p2 = this.trailPoints[i + 1];
                var prog = 1 - (p1.age / p1.maxAge);
                var alpha = prog * 0.8 * intensity.alpha;
                var w = (16 * prog + 1) * sizeMult;

                ctx.beginPath();
                ctx.moveTo(p1.x, p1.y);
                ctx.lineTo(p2.x, p2.y);
                ctx.strokeStyle = rgba(mixColors(theme.secondary, theme.primary, prog), alpha);
                ctx.lineWidth = w;
                ctx.shadowBlur = 14 * intensity.blur;
                ctx.shadowColor = rgba(theme.primary, alpha);
                ctx.stroke();
            }
        }

        // Glowing Comet Head
        var headRadius = 9 * sizeMult;
        var grad = ctx.createRadialGradient(mx, my, 0, mx, my, headRadius * 2.5);
        grad.addColorStop(0, rgba(theme.highlight, 1.0 * intensity.alpha));
        grad.addColorStop(0.35, rgba(theme.accent, 0.9 * intensity.alpha));
        grad.addColorStop(0.7, rgba(theme.primary, 0.45 * intensity.alpha));
        grad.addColorStop(1, rgba(theme.primary, 0));

        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(mx, my, headRadius * 2.5, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = rgba(theme.highlight, 1.0);
        ctx.beginPath();
        ctx.arc(mx, my, headRadius * 0.4, 0, Math.PI * 2);
        ctx.fill();

        ctx.restore();
    };

    // 5. Liquid Trail
    CursorEngine.prototype.drawLiquidTrail = function (ctx, sizeMult, intensity, theme) {
        if (this.liquidNodes.length < 2) return;
        ctx.save();

        // Fluid metaball connected droplets
        for (var i = 0; i < this.liquidNodes.length; i++) {
            var node = this.liquidNodes[i];
            if (node.x === -1000) continue;
            var r = node.radius * sizeMult;
            var prog = 1 - (i / this.liquidNodes.length);
            var alpha = (prog * 0.65 + 0.25) * intensity.alpha;

            // Body
            ctx.beginPath();
            ctx.arc(node.x, node.y, r, 0, Math.PI * 2);
            ctx.fillStyle = rgba(theme.accent, alpha);
            ctx.shadowBlur = 10 * intensity.blur;
            ctx.shadowColor = rgba(theme.primary, alpha * 0.8);
            ctx.fill();

            // Liquid glass specular highlight arc
            ctx.beginPath();
            ctx.arc(node.x - r * 0.28, node.y - r * 0.28, r * 0.45, -Math.PI * 0.7, 0);
            ctx.strokeStyle = rgba(theme.highlight, alpha * 0.9);
            ctx.lineWidth = Math.max(1, 1.8 * sizeMult);
            ctx.stroke();
        }
        ctx.restore();
    };

    // 9. Neon Glow Trail
    CursorEngine.prototype.drawNeonGlowTrail = function (ctx, sizeMult, intensity, theme) {
        if (this.trailPoints.length < 2) return;
        ctx.save();
        ctx.lineCap = "round";
        ctx.lineJoin = "round";

        // Pass 1: Wide neon bloom
        ctx.shadowBlur = 28 * intensity.blur;
        ctx.shadowColor = rgba(theme.secondary, 0.9);
        for (var i = 0; i < this.trailPoints.length - 1; i++) {
            var p1 = this.trailPoints[i];
            var p2 = this.trailPoints[i + 1];
            var prog1 = 1 - (p1.age / p1.maxAge);
            ctx.beginPath();
            ctx.moveTo(p1.x, p1.y);
            ctx.lineTo(p2.x, p2.y);
            ctx.strokeStyle = rgba(theme.secondary, prog1 * 0.35 * intensity.alpha);
            ctx.lineWidth = (22 * prog1 + 4) * sizeMult;
            ctx.stroke();
        }

        // Pass 2: Vibrant neon tube
        ctx.shadowBlur = 12 * intensity.blur;
        ctx.shadowColor = rgba(theme.primary, 1.0);
        for (var j = 0; j < this.trailPoints.length - 1; j++) {
            var cp1 = this.trailPoints[j];
            var cp2 = this.trailPoints[j + 1];
            var prog2 = 1 - (cp1.age / cp1.maxAge);
            ctx.beginPath();
            ctx.moveTo(cp1.x, cp1.y);
            ctx.lineTo(cp2.x, cp2.y);
            ctx.strokeStyle = rgba(theme.primary, prog2 * 0.85 * intensity.alpha);
            ctx.lineWidth = (8 * prog2 + 2) * sizeMult;
            ctx.stroke();
        }

        // Pass 3: Brilliant neon core wire
        ctx.shadowBlur = 4;
        ctx.shadowColor = rgba(theme.highlight, 1.0);
        for (var k = 0; k < this.trailPoints.length - 1; k++) {
            var fp1 = this.trailPoints[k];
            var fp2 = this.trailPoints[k + 1];
            var prog3 = 1 - (fp1.age / fp1.maxAge);
            ctx.beginPath();
            ctx.moveTo(fp1.x, fp1.y);
            ctx.lineTo(fp2.x, fp2.y);
            ctx.strokeStyle = rgba(theme.highlight, prog3 * 0.95 * intensity.alpha);
            ctx.lineWidth = Math.max(1.5, 2.6 * prog3 * sizeMult);
            ctx.stroke();
        }
        ctx.restore();
    };

    // 10. Soft Spotlight
    CursorEngine.prototype.drawSoftSpotlight = function (ctx, x, y, sizeMult, intensity, theme) {
        var radius = 175 * sizeMult;
        ctx.save();
        var grad = ctx.createRadialGradient(x, y, 0, x, y, radius);
        grad.addColorStop(0, rgba(theme.accent, 0.24 * intensity.alpha));
        grad.addColorStop(0.35, rgba(theme.primary, 0.12 * intensity.alpha));
        grad.addColorStop(0.7, rgba(theme.secondary, 0.05 * intensity.alpha));
        grad.addColorStop(1, rgba(theme.primary, 0));

        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(x, y, radius, 0, Math.PI * 2);
        ctx.fill();

        // Subtle core beacon
        var coreGrad = ctx.createRadialGradient(x, y, 0, x, y, 22 * sizeMult);
        coreGrad.addColorStop(0, rgba(theme.highlight, 0.45 * intensity.alpha));
        coreGrad.addColorStop(1, rgba(theme.accent, 0));
        ctx.fillStyle = coreGrad;
        ctx.beginPath();
        ctx.arc(x, y, 22 * sizeMult, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
    };

    // 11. Cursor Halo
    CursorEngine.prototype.drawCursorHalo = function (ctx, x, y, sizeMult, intensity, theme, tSec) {
        var pulse = Math.sin(tSec * 3.5) * 4;
        var r = (24 + pulse) * sizeMult;
        ctx.save();

        // Outer soft glow aura
        ctx.shadowBlur = 16 * intensity.blur;
        ctx.shadowColor = rgba(theme.primary, 0.9);

        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.strokeStyle = rgba(theme.accent, 0.85 * intensity.alpha);
        ctx.lineWidth = 2.2 * sizeMult;
        ctx.stroke();

        // Subtle concentric inner ring
        ctx.beginPath();
        ctx.arc(x, y, r * 0.65, 0, Math.PI * 2);
        ctx.strokeStyle = rgba(theme.highlight, 0.5 * intensity.alpha);
        ctx.lineWidth = 1.2 * sizeMult;
        ctx.stroke();

        // Orbital satellite dot
        var orbitAngle = tSec * 2.5;
        var ox = x + Math.cos(orbitAngle) * r;
        var oy = y + Math.sin(orbitAngle) * r;
        ctx.fillStyle = rgba(theme.highlight, 0.95 * intensity.alpha);
        ctx.beginPath();
        ctx.arc(ox, oy, 2.5 * sizeMult, 0, Math.PI * 2);
        ctx.fill();

        ctx.restore();
    };

    // 12. Mouse-Following Glow
    CursorEngine.prototype.drawMouseGlow = function (ctx, x, y, sizeMult, intensity, theme) {
        var radius = 95 * sizeMult;
        ctx.save();
        var grad = ctx.createRadialGradient(x, y, 0, x, y, radius);
        grad.addColorStop(0, rgba(theme.accent, 0.52 * intensity.alpha));
        grad.addColorStop(0.38, rgba(theme.tertiary, 0.22 * intensity.alpha));
        grad.addColorStop(0.75, rgba(theme.secondary, 0.08 * intensity.alpha));
        grad.addColorStop(1, rgba(theme.secondary, 0));

        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(x, y, radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
    };

    // 13. Ambient Cursor Glow
    CursorEngine.prototype.drawAmbientGlow = function (ctx, x, y, sizeMult, intensity, theme, tSec) {
        var pulse = Math.sin(tSec * 1.8) * 12;
        var radius = (250 + pulse) * sizeMult;
        ctx.save();

        var grad = ctx.createRadialGradient(x, y, 0, x, y, radius);
        grad.addColorStop(0, rgba(theme.accent, 0.16 * intensity.alpha));
        grad.addColorStop(0.4, rgba(theme.primary, 0.08 * intensity.alpha));
        grad.addColorStop(0.75, rgba(theme.secondary, 0.03 * intensity.alpha));
        grad.addColorStop(1, rgba(theme.primary, 0));

        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(x, y, radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
    };

    // Update and Draw Particles
    CursorEngine.prototype.renderParticles = function (ctx, dt, sizeMult, speedMult, intensity, theme) {
        for (var i = this.particles.length - 1; i >= 0; i--) {
            var p = this.particles[i];
            p.life += dt;
            if (p.life >= p.maxLife) {
                this.particles.splice(i, 1);
                continue;
            }

            var progress = p.life / p.maxLife;
            var alpha = (1 - progress) * intensity.alpha;

            p.x += p.vx * dt;
            p.y += p.vy * dt;

            ctx.save();
            switch (p.type) {
                // 2. Sparkle
                case "sparkle":
                    p.rotation += p.rotSpeed * dt;
                    p.twinklePhase += p.twinkleSpeed * dt;
                    var twinkle = (Math.sin(p.twinklePhase) * 0.45 + 0.55);
                    var curAlpha = alpha * twinkle;
                    var color = p.colorVariant > 0.5 ? theme.highlight : theme.accent;

                    ctx.translate(p.x, p.y);
                    ctx.rotate(p.rotation);
                    ctx.fillStyle = rgba(color, curAlpha);
                    ctx.shadowBlur = 8 * intensity.blur;
                    ctx.shadowColor = rgba(theme.primary, curAlpha);

                    // 4-point star
                    var s = p.size * (1 - progress * 0.5);
                    ctx.beginPath();
                    ctx.moveTo(0, -s);
                    ctx.quadraticCurveTo(0, 0, s, 0);
                    ctx.quadraticCurveTo(0, 0, 0, s);
                    ctx.quadraticCurveTo(0, 0, -s, 0);
                    ctx.quadraticCurveTo(0, 0, 0, -s);
                    ctx.fill();
                    break;

                // 3. Dust
                case "dust":
                    ctx.fillStyle = rgba(theme.primary, p.alpha * (1 - progress));
                    ctx.shadowBlur = 4;
                    ctx.shadowColor = rgba(theme.secondary, 0.5);
                    ctx.beginPath();
                    ctx.arc(p.x, p.y, p.radius * (1 - progress * 0.3), 0, Math.PI * 2);
                    ctx.fill();
                    break;

                // 8. Sprinkles
                case "sprinkle":
                    p.angle += p.vAngle * dt;
                    p.flip += p.vFlip * dt;
                    var colors = [theme.primary, theme.secondary, theme.tertiary, theme.accent];
                    var spColor = colors[p.colorType];

                    ctx.translate(p.x, p.y);
                    ctx.rotate(p.angle);
                    ctx.scale(Math.cos(p.flip), 1);
                    ctx.fillStyle = rgba(spColor, alpha);

                    var sz = p.size;
                    if (p.shape === "circle") {
                        ctx.beginPath();
                        ctx.arc(0, 0, sz * 0.6, 0, Math.PI * 2);
                        ctx.fill();
                    } else if (p.shape === "rect") {
                        ctx.fillRect(-sz * 0.6, -sz * 0.3, sz * 1.2, sz * 0.6);
                    } else if (p.shape === "pill") {
                        ctx.beginPath();
                        ctx.roundRect ? ctx.roundRect(-sz * 0.8, -sz * 0.3, sz * 1.6, sz * 0.6, 3) : ctx.rect(-sz * 0.8, -sz * 0.3, sz * 1.6, sz * 0.6);
                        ctx.fill();
                    } else {
                        // Diamond
                        ctx.beginPath();
                        ctx.moveTo(0, -sz * 0.7);
                        ctx.lineTo(sz * 0.7, 0);
                        ctx.lineTo(0, sz * 0.7);
                        ctx.lineTo(-sz * 0.7, 0);
                        ctx.fill();
                    }
                    break;

                // 14. Mystic Runes
                case "rune":
                    p.angle += p.vAngle * dt;
                    ctx.translate(p.x, p.y);
                    ctx.rotate(p.angle);
                    ctx.font = "bold " + Math.round(p.size) + "px monospace";
                    ctx.textAlign = "center";
                    ctx.textBaseline = "middle";
                    ctx.shadowBlur = 12 * intensity.blur;
                    ctx.shadowColor = rgba(theme.accent, alpha);
                    ctx.fillStyle = rgba(theme.highlight, alpha * 0.95);
                    ctx.fillText(p.char, 0, 0);
                    break;

                // 15. Bubble Trail
                case "bubble":
                    p.wobblePhase += p.wobbleSpeed * dt;
                    var wobbleX = Math.sin(p.wobblePhase) * 2;
                    var bRadius = Math.max(1, p.radius * (1 - progress * 0.35));

                    ctx.translate(p.x + wobbleX, p.y);
                    // Translucent sphere fill
                    var bGrad = ctx.createRadialGradient(-bRadius * 0.3, -bRadius * 0.3, 0, 0, 0, bRadius);
                    bGrad.addColorStop(0, rgba(theme.highlight, 0.45 * alpha));
                    bGrad.addColorStop(0.65, rgba(theme.tertiary, 0.22 * alpha));
                    bGrad.addColorStop(1, rgba(theme.primary, 0.38 * alpha));
                    ctx.fillStyle = bGrad;
                    ctx.beginPath();
                    ctx.arc(0, 0, bRadius, 0, Math.PI * 2);
                    ctx.fill();

                    // Bubble rim
                    ctx.strokeStyle = rgba(theme.highlight, 0.6 * alpha);
                    ctx.lineWidth = 1.2 * sizeMult;
                    ctx.stroke();

                    // Curved glossy specular highlight
                    ctx.beginPath();
                    ctx.arc(-bRadius * 0.32, -bRadius * 0.32, bRadius * 0.42, -Math.PI * 0.8, -Math.PI * 0.1);
                    ctx.strokeStyle = rgba(theme.white, 0.85 * alpha);
                    ctx.lineWidth = Math.max(1, 1.6 * sizeMult);
                    ctx.stroke();
                    break;

                // 16. Smoke Trail
                case "smoke":
                    p.angle += p.vAngle * dt;
                    var smRadius = p.radius * (1 + progress * 2.8);
                    var smAlpha = (1 - progress) * (1 - progress) * 0.45 * intensity.alpha;

                    ctx.translate(p.x, p.y);
                    ctx.rotate(p.angle);
                    var smGrad = ctx.createRadialGradient(0, 0, 0, 0, 0, smRadius);
                    smGrad.addColorStop(0, rgba(theme.secondary, smAlpha * 1.2));
                    smGrad.addColorStop(0.5, rgba(theme.primary, smAlpha * 0.6));
                    smGrad.addColorStop(1, rgba(theme.primary, 0));

                    ctx.fillStyle = smGrad;
                    ctx.beginPath();
                    ctx.arc(0, 0, smRadius, 0, Math.PI * 2);
                    ctx.fill();
                    break;

                // 17. Pixel Disintegration
                case "pixel":
                    ctx.fillStyle = rgba(theme.accent, alpha);
                    ctx.shadowBlur = 6 * intensity.blur;
                    ctx.shadowColor = rgba(theme.primary, alpha);
                    var px = Math.round(p.x);
                    var py = Math.round(p.y);
                    var psz = p.size;
                    ctx.fillRect(px, py, psz, psz);

                    ctx.strokeStyle = rgba(theme.highlight, alpha * 0.75);
                    ctx.lineWidth = 1;
                    ctx.strokeRect(px, py, psz, psz);
                    break;

                // Electric spark
                case "electric-spark":
                    ctx.fillStyle = rgba(theme.highlight, alpha);
                    ctx.shadowBlur = 8;
                    ctx.shadowColor = rgba(theme.primary, alpha);
                    ctx.beginPath();
                    ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
                    ctx.fill();
                    break;
            }
            ctx.restore();
        }
    };

    // 6. Energy Wave
    CursorEngine.prototype.renderWaves = function (ctx, dt, intensity, theme) {
        for (var i = this.waves.length - 1; i >= 0; i--) {
            var w = this.waves[i];
            w.life += dt;
            if (w.life >= w.maxLife) {
                this.waves.splice(i, 1);
                continue;
            }
            var progress = w.life / w.maxLife;
            var curRadius = w.radius + (w.maxRadius - w.radius) * progress;
            var alpha = (1 - progress) * w.opacity;

            ctx.save();
            ctx.beginPath();
            ctx.arc(w.x, w.y, curRadius, 0, Math.PI * 2);
            ctx.strokeStyle = rgba(theme.accent, alpha);
            ctx.lineWidth = Math.max(1, 3.5 * (1 - progress));
            ctx.shadowBlur = 12 * intensity.blur;
            ctx.shadowColor = rgba(theme.primary, alpha);
            ctx.stroke();

            // Inner high-energy ripple ring
            if (progress < 0.6) {
                ctx.beginPath();
                ctx.arc(w.x, w.y, curRadius * 0.65, 0, Math.PI * 2);
                ctx.strokeStyle = rgba(theme.highlight, alpha * 0.7);
                ctx.lineWidth = 1.2;
                ctx.stroke();
            }
            ctx.restore();
        }
    };

    // 7. Electric Bolts
    CursorEngine.prototype.renderElectricBolts = function (ctx, dt, intensity, theme) {
        for (var i = this.electricBolts.length - 1; i >= 0; i--) {
            var bolt = this.electricBolts[i];
            bolt.life += dt;
            if (bolt.life >= bolt.maxLife) {
                this.electricBolts.splice(i, 1);
                continue;
            }
            var alpha = (1 - (bolt.life / bolt.maxLife)) * intensity.alpha;

            ctx.save();
            ctx.shadowBlur = 10 * intensity.blur;
            ctx.shadowColor = rgba(theme.primary, alpha);
            ctx.strokeStyle = rgba(theme.highlight, alpha);
            ctx.lineWidth = 1.8;

            ctx.beginPath();
            for (var p = 0; p < bolt.points.length; p++) {
                var pt = bolt.points[p];
                if (p === 0) ctx.moveTo(pt.x, pt.y);
                else ctx.lineTo(pt.x, pt.y);
            }
            ctx.stroke();

            // Saturated outer branch aura
            ctx.strokeStyle = rgba(theme.accent, alpha * 0.6);
            ctx.lineWidth = 3.6;
            ctx.stroke();
            ctx.restore();
        }
    };

    // 18. Glitch Fragments
    CursorEngine.prototype.renderGlitchFragments = function (ctx, dt, intensity, theme) {
        for (var i = this.glitchFragments.length - 1; i >= 0; i--) {
            var gf = this.glitchFragments[i];
            gf.life += dt;
            if (gf.life >= gf.maxLife) {
                this.glitchFragments.splice(i, 1);
                continue;
            }
            var alpha = (1 - (gf.life / gf.maxLife)) * intensity.alpha;

            ctx.save();
            var gx = Math.round(gf.x);
            var gy = Math.round(gf.y);
            var off = gf.rgbOffset;

            // Chromatic red/magenta displacement slice
            ctx.fillStyle = rgba(theme.primary, alpha * 0.75);
            ctx.fillRect(gx - off, gy, gf.width, gf.height);

            // Chromatic cyan/secondary displacement slice
            ctx.fillStyle = rgba(theme.secondary, alpha * 0.75);
            ctx.fillRect(gx + off, gy, gf.width, gf.height);

            // Core digital line
            ctx.fillStyle = rgba(theme.highlight, alpha * 0.95);
            ctx.fillRect(gx, gy, gf.width, gf.height);
            ctx.restore();
        }
    };

    // Click Bursts Renderer
    CursorEngine.prototype.renderClickBursts = function (ctx, dt, theme) {
        for (var i = this.clickBursts.length - 1; i >= 0; i--) {
            var b = this.clickBursts[i];
            b.life += dt;
            if (b.life >= b.maxLife) {
                this.clickBursts.splice(i, 1);
                continue;
            }
            var prog = b.life / b.maxLife;
            var alpha = (1 - prog) * b.intensity.alpha;
            var r = (prog * 65 + 12) * b.sizeMult;

            ctx.save();
            ctx.beginPath();
            ctx.arc(b.x, b.y, r, 0, Math.PI * 2);
            ctx.strokeStyle = rgba(theme.accent, alpha);
            ctx.lineWidth = Math.max(1, 4 * (1 - prog));
            ctx.shadowBlur = 16 * b.intensity.blur;
            ctx.shadowColor = rgba(theme.primary, alpha);
            ctx.stroke();

            // Inner fast shockwave
            ctx.beginPath();
            ctx.arc(b.x, b.y, r * 0.5, 0, Math.PI * 2);
            ctx.strokeStyle = rgba(theme.highlight, alpha * 0.85);
            ctx.lineWidth = 2 * (1 - prog);
            ctx.stroke();

            ctx.restore();
        }
    };

    // Public setter methods for Settings UI
    CursorEngine.prototype.setEffect = function (effectId) {
        if (effectId === "disabled") {
            this.settings.enabled = false;
            this.settings.selectedEffect = "disabled";
        } else {
            this.settings.enabled = true;
            this.settings.selectedEffect = effectId;
        }
        this.saveSettings();
        this.updateRunningState();
    };

    CursorEngine.prototype.setControl = function (control, value) {
        if (this.settings.hasOwnProperty(control)) {
            this.settings[control] = value;
            this.saveSettings();
        }
    };

    // ============================================================================
    // Mini Animated Previews for Settings Page Cards
    // ============================================================================
    function PreviewManager(engine) {
        this.engine = engine;
        this.previews = [];
        this.observer = null;
        this.rafId = null;
        this.isLooping = false;
        this.init();
    }

    PreviewManager.prototype.init = function () {
        var canvases = document.querySelectorAll(".cursor-preview-canvas");
        if (!canvases.length) return;

        var self = this;
        canvases.forEach(function (canv) {
            var effectId = canv.getAttribute("data-preview-effect");
            var ctx = canv.getContext("2d", { alpha: true });
            var item = {
                canvas: canv,
                ctx: ctx,
                effectId: effectId,
                width: canv.width,
                height: canv.height,
                visible: true,
                trail: [],
                particles: [],
                waves: [],
                nodes: []
            };

            // Init liquid nodes for liquid-trail preview
            for (var n = 0; n < 10; n++) {
                item.nodes.push({ x: item.width / 2, y: item.height / 2, vx: 0, vy: 0, radius: 11 - n * 0.85 });
            }

            self.previews.push(item);
        });

        // IntersectionObserver: only animate visible cards
        if ("IntersectionObserver" in window) {
            this.observer = new IntersectionObserver(function (entries) {
                entries.forEach(function (entry) {
                    for (var i = 0; i < self.previews.length; i++) {
                        if (self.previews[i].canvas === entry.target) {
                            self.previews[i].visible = entry.isIntersecting;
                            break;
                        }
                    }
                });
            }, { threshold: 0.1 });

            this.previews.forEach(function (p) {
                self.observer.observe(p.canvas);
            });
        }

        this.startLoop();
    };

    PreviewManager.prototype.startLoop = function () {
        if (this.isLooping) return;
        this.isLooping = true;
        var self = this;
        var lastTime = performance.now();

        function tick(now) {
            if (!self.isLooping) return;
            var dt = Math.min((now - lastTime) / 1000, 0.1);
            lastTime = now;

            self.render(dt, now);
            self.rafId = requestAnimationFrame(tick);
        }
        this.rafId = requestAnimationFrame(tick);
    };

    PreviewManager.prototype.render = function (dt, now) {
        var theme = this.engine.theme.colors;
        var speedMult = SPEED_MAP[this.engine.settings.speed] || 1.0;
        var intensity = INTENSITY_MAP[this.engine.settings.intensity] || INTENSITY_MAP.medium;
        var sizeMult = (SIZE_MAP[this.engine.settings.size] || 1.0) * 0.75; // slightly scaled for card preview

        var tSec = now * 0.001 * speedMult;

        for (var i = 0; i < this.previews.length; i++) {
            var item = this.previews[i];
            if (!item.visible) continue;

            var ctx = item.ctx;
            var w = item.width;
            var h = item.height;

            ctx.clearRect(0, 0, w, h);

            // Simulated cursor moving along a smooth figure-8 path
            var sx = w * 0.5 + Math.sin(tSec * 2.2) * (w * 0.36);
            var sy = h * 0.5 + Math.cos(tSec * 4.4) * (h * 0.28);

            if (item.effectId === "disabled") {
                this.drawDisabledPreview(ctx, w, h, theme);
                continue;
            }

            // Update mini trail
            item.trail.unshift({ x: sx, y: sy, age: 0, maxAge: 320 });
            if (item.trail.length > 24) item.trail.pop();
            for (var tr = item.trail.length - 1; tr >= 0; tr--) {
                item.trail[tr].age += dt * 1000;
                if (item.trail[tr].age >= item.trail[tr].maxAge) item.trail.splice(tr, 1);
            }

            // Spawn mini particles occasionally
            this.updateMiniParticles(item, dt, sx, sy, sizeMult, speedMult, intensity, theme);

            // Draw specific preview effect
            this.drawPreviewEffect(item, ctx, sx, sy, sizeMult, speedMult, intensity, theme, tSec);
        }
    };

    PreviewManager.prototype.drawDisabledPreview = function (ctx, w, h, theme) {
        ctx.save();
        ctx.strokeStyle = rgba(theme.text, 0.3);
        ctx.lineWidth = 2;
        ctx.setLineDash([4, 4]);

        // Draw clean slash circle indicating disabled
        var cx = w / 2;
        var cy = h / 2;
        var r = 18;

        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(cx - r * 0.7, cy - r * 0.7);
        ctx.lineTo(cx + r * 0.7, cy + r * 0.7);
        ctx.stroke();

        ctx.font = "bold 10px sans-serif";
        ctx.fillStyle = rgba(theme.text, 0.45);
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("OFF", cx, cy + r + 10);
        ctx.restore();
    };

    PreviewManager.prototype.updateMiniParticles = function (item, dt, sx, sy, sizeMult, speedMult, intensity, theme) {
        var eff = item.effectId;
        if (eff === "sparkle-trail" && Math.random() < 0.38) {
            var ang = Math.random() * Math.PI * 2;
            item.particles.push({
                type: "sparkle",
                x: sx,
                y: sy,
                vx: Math.cos(ang) * 25 * speedMult,
                vy: Math.sin(ang) * 25 * speedMult,
                size: (Math.random() * 5 + 4) * sizeMult,
                life: 0,
                maxLife: 0.45
            });
        } else if (eff === "dust-particles" && Math.random() < 0.45) {
            item.particles.push({
                type: "dust",
                x: sx + (Math.random() - 0.5) * 8,
                y: sy + (Math.random() - 0.5) * 8,
                vx: (Math.random() - 0.5) * 14 * speedMult,
                vy: -(Math.random() * 12 + 4) * speedMult,
                radius: (Math.random() * 2 + 1) * sizeMult,
                life: 0,
                maxLife: 0.55
            });
        } else if (eff === "energy-wave" && Math.random() < 0.16) {
            item.waves.push({ x: sx, y: sy, r: 2, maxR: 22 * sizeMult, life: 0, maxLife: 0.48 });
        } else if (eff === "sprinkles" && Math.random() < 0.38) {
            item.particles.push({
                type: "sprinkle",
                x: sx,
                y: sy,
                vx: (Math.random() - 0.5) * 35 * speedMult,
                vy: (Math.random() - 0.5) * 35 * speedMult,
                size: (Math.random() * 3 + 3) * sizeMult,
                colorType: Math.floor(Math.random() * 3),
                life: 0,
                maxLife: 0.5
            });
        } else if (eff === "mystic-runes" && Math.random() < 0.15) {
            var runes = ["ᚠ", "ᚢ", "ᚨ", "✧", "✦", "ᛟ", "ᛊ"];
            item.particles.push({
                type: "rune",
                char: runes[Math.floor(Math.random() * runes.length)],
                x: sx,
                y: sy,
                vy: -15 * speedMult,
                size: 11 * sizeMult,
                life: 0,
                maxLife: 0.55
            });
        } else if (eff === "bubble-trail" && Math.random() < 0.28) {
            item.particles.push({
                type: "bubble",
                x: sx + (Math.random() - 0.5) * 6,
                y: sy,
                vx: (Math.random() - 0.5) * 10,
                vy: -(Math.random() * 18 + 10) * speedMult,
                radius: (Math.random() * 7 + 3) * sizeMult,
                life: 0,
                maxLife: 0.6
            });
        } else if (eff === "smoke-trail" && Math.random() < 0.32) {
            item.particles.push({
                type: "smoke",
                x: sx,
                y: sy,
                vx: (Math.random() - 0.5) * 12 * speedMult,
                vy: -(Math.random() * 14 + 6) * speedMult,
                radius: 4 * sizeMult,
                life: 0,
                maxLife: 0.6
            });
        } else if (eff === "pixel-disintegration" && Math.random() < 0.45) {
            var pAng = Math.random() * Math.PI * 2;
            item.particles.push({
                type: "pixel",
                x: sx,
                y: sy,
                vx: Math.cos(pAng) * 35 * speedMult,
                vy: Math.sin(pAng) * 35 * speedMult,
                size: 2.5 * sizeMult,
                life: 0,
                maxLife: 0.42
            });
        }

        // Advance particles
        for (var p = item.particles.length - 1; p >= 0; p--) {
            var pt = item.particles[p];
            pt.life += dt;
            if (pt.life >= pt.maxLife) {
                item.particles.splice(p, 1);
                continue;
            }
            pt.x += (pt.vx || 0) * dt;
            pt.y += (pt.vy || 0) * dt;
        }

        // Advance waves
        for (var w = item.waves.length - 1; w >= 0; w--) {
            var wv = item.waves[w];
            wv.life += dt;
            if (wv.life >= wv.maxLife) {
                item.waves.splice(w, 1);
            }
        }
    };

    PreviewManager.prototype.drawPreviewEffect = function (item, ctx, sx, sy, sizeMult, speedMult, intensity, theme, tSec) {
        var eff = item.effectId;
        ctx.save();

        if (eff === "light-trail" || eff === "neon-glow-trail" || eff === "comet-trail") {
            if (item.trail.length > 1) {
                ctx.lineCap = "round";
                ctx.lineJoin = "round";
                for (var i = 0; i < item.trail.length - 1; i++) {
                    var p1 = item.trail[i];
                    var p2 = item.trail[i + 1];
                    var prog = 1 - (p1.age / p1.maxAge);
                    var alpha = prog * 0.85 * intensity.alpha;
                    var w = (eff === "neon-glow-trail" ? 8 : (eff === "comet-trail" ? 10 : 6)) * prog * sizeMult;

                    ctx.beginPath();
                    ctx.moveTo(p1.x, p1.y);
                    ctx.lineTo(p2.x, p2.y);
                    ctx.strokeStyle = rgba(eff === "neon-glow-trail" ? theme.accent : theme.primary, alpha);
                    ctx.lineWidth = Math.max(1.5, w);
                    ctx.shadowBlur = (eff === "neon-glow-trail" ? 10 : 6) * intensity.blur;
                    ctx.shadowColor = rgba(theme.primary, alpha);
                    ctx.stroke();
                }
            }
            // Pointer head
            ctx.fillStyle = rgba(theme.highlight, 0.95);
            ctx.beginPath();
            ctx.arc(sx, sy, 3.5 * sizeMult, 0, Math.PI * 2);
            ctx.fill();
        } else if (eff === "liquid-trail") {
            // Update preview nodes
            item.nodes[0].x = sx;
            item.nodes[0].y = sy;
            for (var ln = 1; ln < item.nodes.length; ln++) {
                var prev = item.nodes[ln - 1];
                var cur = item.nodes[ln];
                cur.x += (prev.x - cur.x) * 0.28;
                cur.y += (prev.y - cur.y) * 0.28;
                var nr = cur.radius * sizeMult;
                ctx.beginPath();
                ctx.arc(cur.x, cur.y, nr, 0, Math.PI * 2);
                ctx.fillStyle = rgba(theme.accent, 0.7 * intensity.alpha);
                ctx.fill();
            }
        } else if (eff === "soft-spotlight" || eff === "mouse-glow" || eff === "ambient-glow") {
            var rad = (eff === "ambient-glow" ? 48 : (eff === "soft-spotlight" ? 38 : 28)) * sizeMult;
            var g = ctx.createRadialGradient(sx, sy, 0, sx, sy, rad);
            g.addColorStop(0, rgba(theme.accent, 0.65 * intensity.alpha));
            g.addColorStop(0.6, rgba(theme.primary, 0.25 * intensity.alpha));
            g.addColorStop(1, rgba(theme.primary, 0));
            ctx.fillStyle = g;
            ctx.beginPath();
            ctx.arc(sx, sy, rad, 0, Math.PI * 2);
            ctx.fill();
        } else if (eff === "cursor-halo") {
            var pulse = Math.sin(tSec * 4) * 2;
            var hr = (12 + pulse) * sizeMult;
            ctx.beginPath();
            ctx.arc(sx, sy, hr, 0, Math.PI * 2);
            ctx.strokeStyle = rgba(theme.accent, 0.9 * intensity.alpha);
            ctx.lineWidth = 1.8;
            ctx.shadowBlur = 8 * intensity.blur;
            ctx.shadowColor = rgba(theme.primary, 0.8);
            ctx.stroke();
        } else if (eff === "electric-trail") {
            // Jagged mini lightning
            if (item.trail.length > 1) {
                ctx.strokeStyle = rgba(theme.highlight, 0.9);
                ctx.lineWidth = 1.6;
                ctx.beginPath();
                ctx.moveTo(item.trail[0].x, item.trail[0].y);
                for (var el = 1; el < Math.min(item.trail.length, 6); el++) {
                    var ept = item.trail[el];
                    var jx = ept.x + (Math.random() - 0.5) * 4;
                    var jy = ept.y + (Math.random() - 0.5) * 4;
                    ctx.lineTo(jx, jy);
                }
                ctx.stroke();
            }
        } else if (eff === "glitch-trail") {
            // Mini digital glitch bars
            ctx.fillStyle = rgba(theme.primary, 0.85);
            ctx.fillRect(sx - 14, sy - 2, 28, 2);
            ctx.fillStyle = rgba(theme.secondary, 0.85);
            ctx.fillRect(sx - 10, sy + 3, 20, 1.5);
            ctx.fillStyle = rgba(theme.highlight, 0.95);
            ctx.fillRect(sx - 6, sy - 5, 12, 1.5);
        }

        // Draw preview particles
        for (var p = 0; p < item.particles.length; p++) {
            var pt = item.particles[p];
            var prog = pt.life / pt.maxLife;
            var alpha = (1 - prog) * intensity.alpha;

            if (pt.type === "sparkle") {
                ctx.fillStyle = rgba(theme.highlight, alpha);
                ctx.beginPath();
                ctx.arc(pt.x, pt.y, pt.size * (1 - prog * 0.4), 0, Math.PI * 2);
                ctx.fill();
            } else if (pt.type === "dust") {
                ctx.fillStyle = rgba(theme.primary, alpha * 0.7);
                ctx.beginPath();
                ctx.arc(pt.x, pt.y, pt.radius, 0, Math.PI * 2);
                ctx.fill();
            } else if (pt.type === "sprinkle") {
                ctx.fillStyle = rgba(theme.accent, alpha);
                ctx.fillRect(pt.x - pt.size / 2, pt.y - pt.size / 2, pt.size, pt.size);
            } else if (pt.type === "rune") {
                ctx.font = "bold 9px monospace";
                ctx.fillStyle = rgba(theme.highlight, alpha);
                ctx.fillText(pt.char, pt.x, pt.y);
            } else if (pt.type === "bubble") {
                ctx.strokeStyle = rgba(theme.highlight, alpha * 0.8);
                ctx.lineWidth = 1;
                ctx.beginPath();
                ctx.arc(pt.x, pt.y, pt.radius, 0, Math.PI * 2);
                ctx.stroke();
            } else if (pt.type === "smoke") {
                ctx.fillStyle = rgba(theme.primary, alpha * 0.35);
                ctx.beginPath();
                ctx.arc(pt.x, pt.y, pt.radius * (1 + prog * 2), 0, Math.PI * 2);
                ctx.fill();
            } else if (pt.type === "pixel") {
                ctx.fillStyle = rgba(theme.accent, alpha);
                ctx.fillRect(pt.x, pt.y, pt.size, pt.size);
            }
        }

        // Draw preview waves
        for (var wv = 0; wv < item.waves.length; wv++) {
            var wvo = item.waves[wv];
            var wProg = wvo.life / wvo.maxLife;
            ctx.beginPath();
            ctx.arc(wvo.x, wvo.y, wvo.r + (wvo.maxR - wvo.r) * wProg, 0, Math.PI * 2);
            ctx.strokeStyle = rgba(theme.accent, (1 - wProg) * intensity.alpha);
            ctx.lineWidth = 1.5;
            ctx.stroke();
        }

        ctx.restore();
    };

    // ============================================================================
    // Settings Page UI Controller
    // ============================================================================
    function SettingsUI(engine) {
        this.engine = engine;
        this.previewManager = null;
        this.init();
    }

    SettingsUI.prototype.init = function () {
        var grid = document.getElementById("cursor-effects-grid");
        if (!grid) {
            // Not on settings page; engine still runs on the site
            return;
        }

        this.previewManager = new PreviewManager(this.engine);
        this.bindEvents();
        this.updateCardSelection();
        this.updateControlsUI();
    };

    SettingsUI.prototype.refreshPreviewsTheme = function () {
        // Automatically picks up theme changes via engine.theme.colors
    };

    SettingsUI.prototype.bindEvents = function () {
        var self = this;
        var grid = document.getElementById("cursor-effects-grid");
        if (!grid) return;

        // Effect Cards Click & Hover
        grid.addEventListener("click", function (e) {
            var card = e.target.closest(".cursor-effect-card");
            if (!card) return;
            var effectId = card.getAttribute("data-effect-id");
            self.engine.hoverPreviewEffect = null;
            self.engine.setEffect(effectId);
            self.updateCardSelection();
            self.updateControlsUI();
        });

        // Hover Preview without changing selected effect
        grid.addEventListener("mouseover", function (e) {
            var card = e.target.closest(".cursor-effect-card");
            if (!card) return;
            var effectId = card.getAttribute("data-effect-id");
            if (effectId && effectId !== "disabled") {
                self.engine.hoverPreviewEffect = effectId;
                self.engine.updateRunningState();
            }
        });

        grid.addEventListener("mouseleave", function () {
            self.engine.hoverPreviewEffect = null;
            self.engine.updateRunningState();
        });

        // Segmented Controls (Intensity, Size, Speed, Density)
        var segmentedGroups = document.querySelectorAll("[data-cursor-control]");
        segmentedGroups.forEach(function (group) {
            var control = group.getAttribute("data-cursor-control");
            group.addEventListener("click", function (e) {
                var btn = e.target.closest(".cursor-segmented-btn");
                if (!btn) return;
                var value = btn.getAttribute("data-value");
                self.engine.setControl(control, value);

                // Update active state in group
                group.querySelectorAll(".cursor-segmented-btn").forEach(function (b) {
                    b.classList.toggle("is-active", b === btn);
                });
            });
        });

        // Click Effect Toggle Switch
        var clickToggle = document.getElementById("cursor-click-toggle");
        if (clickToggle) {
            clickToggle.addEventListener("click", function () {
                var nextState = !self.engine.settings.clickEffect;
                self.engine.setControl("clickEffect", nextState);
                self.updateClickToggleUI(nextState);
            });
        }
    };

    SettingsUI.prototype.updateCardSelection = function () {
        var activeEffect = this.engine.settings.enabled ? this.engine.settings.selectedEffect : "disabled";
        var cards = document.querySelectorAll(".cursor-effect-card");
        var activeName = "Disabled";

        cards.forEach(function (card) {
            var id = card.getAttribute("data-effect-id");
            var isSelected = (id === activeEffect);
            card.setAttribute("aria-pressed", isSelected ? "true" : "false");
            if (isSelected) {
                var nameEl = card.querySelector(".cursor-card-name");
                if (nameEl) activeName = nameEl.textContent;
            }
        });

        // Update active badge in header
        var titleEl = document.getElementById("cursor-active-title");
        var badgeEl = document.querySelector(".cursor-active-badge");
        if (titleEl) {
            titleEl.textContent = activeName;
        }
        if (badgeEl) {
            badgeEl.classList.toggle("is-disabled", activeEffect === "disabled");
        }
    };

    SettingsUI.prototype.updateControlsUI = function () {
        var settings = this.engine.settings;
        var activeEffect = settings.enabled ? settings.selectedEffect : "disabled";
        var isOff = activeEffect === "disabled";

        // Segmented buttons
        ["intensity", "size", "speed", "density"].forEach(function (ctrl) {
            var val = settings[ctrl];
            var group = document.querySelector('[data-cursor-control="' + ctrl + '"]');
            if (group) {
                group.querySelectorAll(".cursor-segmented-btn").forEach(function (b) {
                    b.classList.toggle("is-active", b.getAttribute("data-value") === val);
                });
            }
        });

        // Density control description for ambient/spotlight
        var densityDesc = document.getElementById("density-desc");
        var densityWrapper = document.querySelector('[data-control-wrapper="density"]');
        if (activeEffect === "soft-spotlight" || activeEffect === "cursor-halo" || activeEffect === "ambient-glow" || activeEffect === "mouse-glow") {
            if (densityDesc) densityDesc.textContent = "Aura expansion and illumination rings";
        } else {
            if (densityDesc) densityDesc.textContent = "Particle emission rate and count";
        }

        // Toggle Click Effect switch
        this.updateClickToggleUI(settings.clickEffect);

        // Dim controls if disabled
        var customizeCard = document.querySelector(".cursor-customize-section");
        if (customizeCard) {
            customizeCard.querySelectorAll(".cursor-control-item").forEach(function (item) {
                item.classList.toggle("is-disabled", isOff);
            });
        }
    };

    SettingsUI.prototype.updateClickToggleUI = function (isActive) {
        var clickToggle = document.getElementById("cursor-click-toggle");
        var labelEl = document.getElementById("cursor-click-label");
        if (clickToggle) {
            clickToggle.classList.toggle("is-active", isActive);
            clickToggle.setAttribute("aria-checked", isActive ? "true" : "false");
        }
        if (labelEl) {
            labelEl.textContent = isActive ? "ON" : "OFF";
        }
    };

    // Initialize globally when DOM is ready
    function bootstrap() {
        var engine = new CursorEngine();
        window.SolvestreakCursorEngine = engine;
        window.CursorSettingsUI = new SettingsUI(engine);

        // Re-run lucide icons if checkmarks were added
        if (window.lucide && window.lucide.createIcons) {
            window.lucide.createIcons();
        }
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", bootstrap);
    } else {
        bootstrap();
    }
})();
