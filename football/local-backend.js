(function () {
    "use strict";

    const SCRIPT_BASE = new URL(
        ".",
        (document.currentScript && document.currentScript.src) || window.location.href
    ).href;
    const nativeFetch = window.fetch ? window.fetch.bind(window) : null;

    // ============ Constants ============
    const FEATURE_LABELS = {
        goals_p90: "Goals / 90",
        assists_p90: "Assists / 90",
        key_passes_p90: "Key Passes / 90",
        big_chances_created_p90: "Big Chances / 90",
        progressive_carries_p90: "Prog. Carries / 90",
        tackles_p90: "Tackles / 90",
        interceptions_p90: "Interceptions / 90",
        clearances_p90: "Clearances / 90",
        recoveries_p90: "Recoveries / 90",
        blocked_shots_p90: "Blocked Shots / 90",
        duels_won_p90: "Duels Won / 90",
        accurate_passes_p90: "Acc. Passes / 90",
        accurate_crosses_p90: "Acc. Crosses / 90",
        accurate_long_balls_p90: "Long Balls / 90",
        accurate_through_balls_p90: "Through Balls / 90",
        touches_p90: "Touches / 90",
        touches_in_opp_box_p90: "Opp Box Touches / 90",
        shots_total_p90: "Shots / 90",
        shots_on_target_p90: "Shots on Target / 90",
        fouls_committed_p90: "Fouls Committed / 90",
        fouls_suffered_p90: "Fouls Suffered / 90",
        height: "Height (cm)",
        weight: "Weight (kg)",
        age: "Age"
    };

    const RADAR_PRIORITY = [
        "goals_p90", "assists_p90", "key_passes_p90", "shots_total_p90",
        "progressive_carries_p90", "touches_in_opp_box_p90", "accurate_passes_p90",
        "tackles_p90", "interceptions_p90", "recoveries_p90", "duels_won_p90",
        "height", "weight", "age"
    ];

    const PER90_METRICS = [
        "goals_p90", "expected_goals_p90", "xg_p90", "assists_p90", "expected_assists_p90",
        "xa_p90", "key_passes_p90", "big_chances_created_p90", "successful_dribbles_p90",
        "progressive_carries_p90", "tackles_p90", "interceptions_p90", "clearances_p90",
        "recoveries_p90", "blocked_shots_p90", "aerial_duels_won_p90", "ground_duels_won_p90",
        "duels_won_p90", "accurate_passes_p90", "accurate_final_third_passes_p90",
        "accurate_crosses_p90", "accurate_long_balls_p90", "accurate_through_balls_p90",
        "touches_p90", "touches_in_opp_box_p90", "shots_total_p90", "shots_on_target_p90",
        "fouls_committed_p90", "fouls_suffered_p90"
    ];

    const PHYSICAL_METRICS = [
        "height", "weight", "age", "sofifa_height", "sofifa_weight",
        "sofifa_pace", "sofifa_sprint_speed", "sofifa_acceleration",
        "sofifa_strength", "sofifa_stamina", "sofifa_jumping", "sofifa_agility", "sofifa_balance"
    ];

    const SERIAL_FIELDS = [
        "player_id", "player", "team", "standard_league", "season",
        "position", "position_name", "age", "height", "weight",
        "citizenship", "market_value_eur", "appearances", "minutes_played",
        "goals", "assists", "goals_p90", "assists_p90", "key_passes_p90",
        "shots_total_p90", "progressive_carries_p90", "tackles_p90",
        "interceptions_p90", "recoveries_p90", "duels_won_p90",
        "accurate_passes_p90", "source"
    ];

    // ============ Numeric & String Helpers ============
    function roundPy(x, d = 0) {
        if (!Number.isFinite(x)) return x;
        const m = Math.pow(10, d);
        const y = x * m;
        const fl = Math.floor(y);
        const diff = y - fl;
        const r = diff === 0.5 ? (fl % 2 === 0 ? fl : fl + 1) : Math.round(y);
        return r / m;
    }

    function toNum(v) {
        if (v === null || v === undefined || v === "") return null;
        const n = Number(v);
        return Number.isFinite(n) ? n : null;
    }

    function normalizeName(text) {
        if (text === null || text === undefined) return "";
        return String(text).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
    }

    function cleanVal(v) {
        if (v === null || v === undefined || (typeof v === "number" && !Number.isFinite(v))) return null;
        if (Number.isInteger(v)) return v;
        if (typeof v === "number") return roundPy(v, 3);
        return v;
    }

    // ============ Fuzzy Matching ============
    function levenshtein(a, b) {
        if (a === b) return 0;
        const la = a.length, lb = b.length;
        if (!la) return lb;
        if (!lb) return la;
        let prev = new Array(lb + 1), cur = new Array(lb + 1);
        for (let j = 0; j <= lb; j++) prev[j] = j;
        for (let i = 1; i <= la; i++) {
            cur[0] = i;
            const ca = a.charCodeAt(i - 1);
            for (let j = 1; j <= lb; j++) {
                const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
                cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
            }
            [prev, cur] = [cur, prev];
        }
        return prev[lb];
    }

    function indelScore(a, b) {
        const la = a.length, lb = b.length;
        if (la + lb === 0) return 100;
        return ((la + lb - levenshtein(a, b)) / (la + lb)) * 100;
    }

    function partialRatio(q, s) {
        if (!q || !s) return 0;
        if (q.length <= s.length) {
            const L = q.length;
            let best = 0;
            for (let start = 0; start + L <= s.length; start++) {
                const score = indelScore(q, s.slice(start, start + L));
                if (score > best) best = score;
            }
            return best;
        }
        return partialRatio(s, q);
    }

    function tokenSortScore(q, s) {
        const a = q.split(/[^a-z0-9]+/).filter(Boolean).sort().join(" ");
        const b = s.split(/[^a-z0-9]+/).filter(Boolean).sort().join(" ");
        return indelScore(a, b);
    }

    function wratioApprox(q, s) {
        if (!q || !s) return q === s ? 100 : 0;
        const full = indelScore(q, s);
        const part = partialRatio(q, s);
        const ts = tokenSortScore(q, s);
        return Math.max(full, 0.9 * part, 0.9 * ts);
    }

    function rowNormName(row) {
        return row.name_norm ? String(row.name_norm) : normalizeName(row.player);
    }

    // ============ Database Engine ============
    let ROWS = [];
    let COLS = new Set();
    let initPromise = null;
    let dbError = null;

    async function initBackend() {
        if (initPromise) return initPromise;
        initPromise = (async () => {
            try {
                const SQL = await initSqlJs({
                    locateFile: f => new URL("data/" + f, SCRIPT_BASE).href
                });
                const dbUrl = new URL("data/players.db", SCRIPT_BASE).href;
                const resp = await nativeFetch(dbUrl);
                if (!resp.ok) throw new Error("Could not load database: HTTP " + resp.status);
                const buf = new Uint8Array(await resp.arrayBuffer());
                const db = new SQL.Database(buf);
                const res = db.exec("SELECT * FROM players_current");
                db.close();
                if (!res.length) {
                    ROWS = [];
                    return;
                }
                const { columns, values } = res[0];
                COLS = new Set(columns);
                ROWS = values.map((row, idx) => {
                    const o = { _row_idx: idx };
                    columns.forEach((c, i) => { o[c] = row[i]; });
                    return o;
                });
            } catch (e) {
                dbError = e.message || String(e);
                console.error("Database initialization failed:", dbError);
                throw e;
            }
        })();
        return initPromise;
    }

    function minutesOf(i) {
        const m = toNum(ROWS[i].minutes_played);
        return m === null ? 0 : m;
    }

    function minutesDescCmp(a, b) {
        return minutesOf(b) - minutesOf(a);
    }

    function findCol(options) {
        for (const opt of options) {
            if (COLS.has(opt)) return opt;
        }
        return null;
    }

    // ============ API Logic ============
    async function apiMeta() {
        await initBackend();
        const leagueCounts = new Map();
        ROWS.forEach(r => {
            const l = r.standard_league;
            if (l != null && l !== "") leagueCounts.set(l, (leagueCounts.get(l) || 0) + 1);
        });
        const leagues = Array.from(leagueCounts.entries())
            .sort((a, b) => a[0].localeCompare(b[0]))
            .map(e => ({ name: e[0], count: e[1] }));

        const positions = Array.from(
            new Set(
                ROWS.filter(r => r.position != null && r.position !== "")
                    .map(r => String(r.position).trim())
            )
        ).sort();

        let updatedAt = null;
        for (const r of ROWS) {
            if (r.updated_at_utc != null) {
                updatedAt = String(r.updated_at_utc);
                break;
            }
        }

        return {
            total_players: ROWS.length,
            leagues,
            positions,
            updated_at_utc: updatedAt
        };
    }

    async function apiSearch(params) {
        await initBackend();
        const q = (params.get("q") || "").trim();
        const leagueFilter = (params.get("league") || "").trim();
        const limit = Math.min(parseInt(params.get("limit") || "25", 10) || 25, 60);

        let poolIdx = ROWS.map((_, i) => i);
        if (leagueFilter && COLS.has("standard_league")) {
            poolIdx = poolIdx.filter(i => ROWS[i].standard_league === leagueFilter);
        }

        if (!q) {
            return {
                players: poolIdx
                    .sort(minutesDescCmp)
                    .slice(0, limit)
                    .map(i => _serialize_player(ROWS[i]))
            };
        }

        const qn = normalizeName(q);
        const hits = poolIdx
            .filter(i => rowNormName(ROWS[i]).includes(qn))
            .sort(minutesDescCmp)
            .slice(0, limit);

        if (hits.length < limit) {
            const seen = new Set(hits);
            const scored = [];
            for (const rowIdx of poolIdx) {
                if (seen.has(rowIdx)) continue;
                const score = wratioApprox(qn, rowNormName(ROWS[rowIdx]));
                if (score >= 55) scored.push({ rowIdx, score });
            }
            scored.sort((a, b) => (b.score - a.score) || minutesDescCmp(a.rowIdx, b.rowIdx));
            const combined = [...hits, ...scored.map(s => s.rowIdx)].slice(0, limit);
            return { players: combined.map(i => _serialize_player(ROWS[i])) };
        }

        return { players: hits.map(i => _serialize_player(ROWS[i])) };
    }

    async function apiSimilar(params) {
        await initBackend();
        const playerIdParam = params.get("player_id");
        const queryParam = (params.get("q") || "").trim();
        let topN = parseInt(params.get("top_n") || "12", 10);
        if (!Number.isFinite(topN)) topN = 12;
        topN = Math.max(3, Math.min(topN, 30));

        let minMinutes = parseFloat(params.get("min_minutes"));
        if (!Number.isFinite(minMinutes)) minMinutes = 450;

        const samePosition = (params.get("same_position") || "true").toLowerCase() === "true";
        let metric = (params.get("metric") || "cosine").toLowerCase();
        if (metric !== "euclidean") metric = "cosine";

        let physicalWeight = parseFloat(params.get("physical_weight"));
        if (!Number.isFinite(physicalWeight)) physicalWeight = 1.0;
        physicalWeight = Math.max(0, Math.min(physicalWeight, 3));

        const leaguesRaw = (params.get("leagues") || "").trim();
        const poolLeagues = leaguesRaw
            ? leaguesRaw.split(",").map(x => x.trim()).filter(Boolean)
            : null;

        let targetIdx = -1;
        if (playerIdParam && COLS.has("player_id")) {
            const want = String(playerIdParam);
            for (let i = 0; i < ROWS.length; i++) {
                const v = ROWS[i].player_id;
                if (v != null && String(v) === want) {
                    targetIdx = i;
                    break;
                }
            }
        }

        if (targetIdx === -1) {
            if (!queryParam) {
                return { __status: 400, error: { error: "Provide player_id or q" } };
            }
            const qn = normalizeName(queryParam);
            const exact = [];
            for (let i = 0; i < ROWS.length; i++) {
                if (rowNormName(ROWS[i]) === qn) exact.push(i);
            }
            if (exact.length) {
                exact.sort(minutesDescCmp);
                targetIdx = exact[0];
            } else {
                let bestIdx = -1;
                let bestScore = -1;
                for (let i = 0; i < ROWS.length; i++) {
                    const score = wratioApprox(qn, rowNormName(ROWS[i]));
                    if (
                        score > bestScore ||
                        (score === bestScore && bestIdx !== -1 && minutesOf(i) > minutesOf(bestIdx))
                    ) {
                        bestScore = score;
                        bestIdx = i;
                    }
                }
                if (bestIdx === -1 || bestScore < 55) {
                    return { __status: 404, error: { error: `Player '${queryParam}' not found` } };
                }
                targetIdx = bestIdx;
            }
        }

        const targetRow = ROWS[targetIdx];
        let pool = ROWS.map((_, i) => i);

        const leagueCol = findCol(["standard_league", "league"]);
        if (poolLeagues && poolLeagues.length && leagueCol) {
            const allowed = new Set(poolLeagues);
            pool = pool.filter(i => allowed.has(ROWS[i][leagueCol]) || i === targetIdx);
        }

        if (COLS.has("minutes_played") && minMinutes > 0) {
            pool = pool.filter(i => minutesOf(i) >= minMinutes || i === targetIdx);
        }

        if (samePosition && COLS.has("position") && targetRow.position != null) {
            const tpos = String(targetRow.position).trim();
            pool = pool.filter(
                i => (ROWS[i].position == null ? "" : String(ROWS[i].position).trim()) === tpos || i === targetIdx
            );
        }

        if (pool.length < 2) {
            return {
                __status: 400,
                error: { error: "Not enough players remain after filters. Lower min minutes or widen leagues." }
            };
        }

        const hasDataInPool = col => pool.some(i => toNum(ROWS[i][col]) !== null);

        const per90_cols = PER90_METRICS.filter(c => COLS.has(c) && hasDataInPool(c));
        let phys_cols = PHYSICAL_METRICS.filter(c => COLS.has(c) && hasDataInPool(c));
        if (phys_cols.includes("height") && phys_cols.includes("sofifa_height")) {
            phys_cols = phys_cols.filter(c => c !== "sofifa_height");
        }
        if (phys_cols.includes("weight") && phys_cols.includes("sofifa_weight")) {
            phys_cols = phys_cols.filter(c => c !== "sofifa_weight");
        }

        const feature_cols = [...per90_cols, ...phys_cols];
        if (!feature_cols.length) {
            return {
                __status: 400,
                error: { error: "No valid per-90 or physical metrics available for this player." }
            };
        }

        const X_raw = pool.map(rowIdx => feature_cols.map(c => toNum(ROWS[rowIdx][c])));
        const keepPositions = [];
        for (let idx = 0; idx < pool.length; idx++) {
            let count = 0;
            for (let c = 0; c < feature_cols.length; c++) {
                if (X_raw[idx][c] !== null) count++;
            }
            if (count / feature_cols.length >= 0.5 || pool[idx] === targetIdx) {
                keepPositions.push(idx);
            }
        }

        const finalPool = keepPositions.map(idx => pool[idx]);
        const finalX_raw = keepPositions.map(idx => X_raw[idx]);

        if (finalPool.length < 2) {
            return {
                __status: 400,
                error: { error: "Not enough players with matching metrics after coverage filter." }
            };
        }

        // Precompute sorted column medians, then Z-score standardize
        const nRows = finalPool.length;
        const nCols = feature_cols.length;
        const medians = new Array(nCols).fill(0);

        for (let c = 0; c < nCols; c++) {
            const vals = [];
            for (let r = 0; r < nRows; r++) {
                if (finalX_raw[r][c] !== null) vals.push(finalX_raw[r][c]);
            }
            vals.sort((a, b) => a - b);
            if (vals.length > 0) {
                const mid = Math.floor(vals.length / 2);
                medians[c] = vals.length % 2 === 0 ? (vals[mid - 1] + vals[mid]) / 2 : vals[mid];
            }
        }

        const X_imputed = finalX_raw.map(row =>
            row.map((val, c) => (val !== null ? val : medians[c]))
        );

        const means = new Array(nCols).fill(0);
        const stds = new Array(nCols).fill(1);
        for (let c = 0; c < nCols; c++) {
            let sum = 0;
            for (let r = 0; r < nRows; r++) sum += X_imputed[r][c];
            const mean = sum / nRows;
            means[c] = mean;

            let sq = 0;
            for (let r = 0; r < nRows; r++) {
                const d = X_imputed[r][c] - mean;
                sq += d * d;
            }
            stds[c] = Math.sqrt(sq / nRows);
        }

        let X_scaled = X_imputed.map(row =>
            row.map((val, c) => (stds[c] === 0 ? 0 : (val - means[c]) / stds[c]))
        );

        if (physicalWeight !== 1.0 && phys_cols.length) {
            const weights = new Array(nCols).fill(1.0);
            for (let i = 0; i < phys_cols.length; i++) {
                weights[per90_cols.length + i] = physicalWeight;
            }
            X_scaled = X_scaled.map(row =>
                row.map((val, c) => val * Math.sqrt(weights[c]))
            );
        }

        const tposIdx = finalPool.indexOf(targetIdx);
        const tVec = X_scaled[tposIdx];

        let scores;
        if (metric === "euclidean") {
            scores = X_scaled.map(row => {
                let sum = 0;
                for (let c = 0; c < nCols; c++) {
                    const d = row[c] - tVec[c];
                    sum += d * d;
                }
                return roundPy(100.0 / (1.0 + Math.sqrt(sum)), 2);
            });
        } else {
            scores = X_scaled.map(row => {
                let dot = 0, n1 = 0, n2 = 0;
                for (let c = 0; c < nCols; c++) {
                    dot += row[c] * tVec[c];
                    n1 += row[c] * row[c];
                    n2 += tVec[c] * tVec[c];
                }
                const cos = (n1 === 0 || n2 === 0) ? 0 : dot / (Math.sqrt(n1) * Math.sqrt(n2));
                return roundPy(((cos + 1.0) / 2.0) * 100.0, 2);
            });
        }

        const nComp = Math.min(2, nCols, nRows);
        const { coords, varRatio } = performPCA(X_scaled, nComp);

        // Positional percentiles keyed by [poolIdx][colName]
        const pctByPoolIdx = Array.from({ length: nRows }, () => ({}));
        for (let c = 0; c < nCols; c++) {
            const colName = feature_cols[c];
            const vals = [];
            for (let r = 0; r < nRows; r++) {
                if (finalX_raw[r][c] !== null) vals.push(finalX_raw[r][c]);
            }
            if (!vals.length) {
                for (let r = 0; r < nRows; r++) pctByPoolIdx[r][colName] = null;
                continue;
            }
            for (let r = 0; r < nRows; r++) {
                const v = finalX_raw[r][c];
                if (v === null) {
                    pctByPoolIdx[r][colName] = null;
                } else {
                    let less = 0, equal = 0;
                    for (let k = 0; k < vals.length; k++) {
                        if (vals[k] < v) less++;
                        else if (vals[k] === v) equal++;
                    }
                    const avgRank = less + (equal + 1) / 2;
                    pctByPoolIdx[r][colName] = roundPy((avgRank / vals.length) * 100, 1);
                }
            }
        }

        const poolData = finalPool.map((globalIdx, poolIdx) => ({
            ...ROWS[globalIdx],
            _pool_idx: poolIdx,
            similarity_pct: scores[poolIdx],
            pca_x: roundPy(coords[poolIdx][0], 4),
            pca_y: roundPy(coords[poolIdx][1], 4)
        }));

        const targetExtra = _pack_features_robust(tposIdx, feature_cols, finalPool, pctByPoolIdx, coords);
        targetExtra.similarity_pct = 100.0;
        const targetPayload = _serialize_player(poolData[tposIdx], targetExtra);

        const topDf = poolData
            .filter((_, idx) => idx !== tposIdx)
            .sort((a, b) => b.similarity_pct - a.similarity_pct)
            .slice(0, topN);

        const topIds = new Set(topDf.map(r => r.player_id));

        const matchesPayload = topDf.map((r, rank) => {
            const extra = _pack_features_robust(r._pool_idx, feature_cols, finalPool, pctByPoolIdx, coords);
            extra.similarity_pct = r.similarity_pct;
            extra.rank = rank + 1;
            return _serialize_player(r, extra);
        });

        const galaxy = poolData.map(r => ({
            player_id: cleanVal(r.player_id),
            player: r.player,
            team: r.team,
            league: r.standard_league,
            position: r.position,
            minutes_played: cleanVal(r.minutes_played),
            similarity_pct: r.similarity_pct,
            x: r.pca_x,
            y: r.pca_y,
            is_target: r.player_id === targetRow.player_id,
            is_top: topIds.has(r.player_id)
        }));

        const featureSet = new Set(feature_cols);
        const radar_axes = RADAR_PRIORITY.filter(c => featureSet.has(c));
        if (radar_axes.length < 5) {
            for (const c of feature_cols) {
                if (!radar_axes.includes(c)) radar_axes.push(c);
                if (radar_axes.length >= 10) break;
            }
        }

        return {
            target: targetPayload,
            matches: matchesPayload,
            feature_cols,
            per90_cols,
            phys_cols,
            feature_labels: Object.fromEntries(feature_cols.map(c => [c, FEATURE_LABELS[c] || c])),
            radar_axes,
            pool_size: poolData.length,
            pca_variance: varRatio,
            galaxy
        };
    }

    function performPCA(X, nComp) {
        const n = X.length;
        const p = X[0].length;
        const means = new Array(p).fill(0);
        for (let c = 0; c < p; c++) {
            for (let r = 0; r < n; r++) means[c] += X[r][c];
            means[c] /= n;
        }
        const centered = X.map(row => row.map((v, c) => v - means[c]));
        const denom = Math.max(n - 1, 1);
        const S = Array.from({ length: p }, () => new Array(p).fill(0));
        for (let a = 0; a < p; a++) {
            for (let b = a; b < p; b++) {
                let sum = 0;
                for (let r = 0; r < n; r++) sum += centered[r][a] * centered[r][b];
                const cov = sum / denom;
                S[a][b] = cov;
                S[b][a] = cov;
            }
        }

        const V = Array.from({ length: p }, (_, i) =>
            Array.from({ length: p }, (_, j) => (i === j ? 1 : 0))
        );
        const A = S.map(r => [...r]);
        const maxRotations = Math.max(100, p * p * 12);

        for (let iter = 0; iter < maxRotations; iter++) {
            let maxOff = 0, pi = 0, pj = 0;
            for (let i = 0; i < p; i++) {
                for (let j = i + 1; j < p; j++) {
                    const absVal = Math.abs(A[i][j]);
                    if (absVal > maxOff) {
                        maxOff = absVal;
                        pi = i;
                        pj = j;
                    }
                }
            }
            if (maxOff < 1e-9) break;

            const theta = 0.5 * Math.atan2(2 * A[pi][pj], A[pi][pi] - A[pj][pj]);
            const c = Math.cos(theta), s = Math.sin(theta);

            for (let i = 0; i < p; i++) {
                const vip = V[i][pi], vjp = V[i][pj];
                V[i][pi] = c * vip + s * vjp;
                V[i][pj] = -s * vip + c * vjp;
            }

            const appi = A[pi][pi], appj = A[pj][pj], appij = A[pi][pj];
            A[pi][pi] = c * c * appi + 2 * s * c * appij + s * s * appj;
            A[pj][pj] = s * s * appi - 2 * s * c * appij + c * c * appj;
            A[pi][pj] = 0;
            A[pj][pi] = 0;

            for (let i = 0; i < p; i++) {
                if (i !== pi && i !== pj) {
                    const aip = A[i][pi], ajp = A[i][pj];
                    A[i][pi] = c * aip + s * ajp;
                    A[i][pj] = -s * aip + c * ajp;
                    A[pi][i] = A[i][pi];
                    A[pj][i] = A[i][pj];
                }
            }
        }

        const eigs = [];
        for (let i = 0; i < p; i++) {
            eigs.push({ val: Math.max(0, A[i][i]), vec: V.map(row => row[i]) });
        }
        eigs.sort((a, b) => b.val - a.val);

        const totalVar = eigs.reduce((acc, e) => acc + e.val, 0);
        const varRatio = [
            eigs[0] && totalVar > 0 ? roundPy((eigs[0].val / totalVar) * 100, 1) : 0.0,
            nComp > 1 && eigs[1] && totalVar > 0 ? roundPy((eigs[1].val / totalVar) * 100, 1) : 0.0
        ];

        const coords = Array.from({ length: n }, () => [0, 0]);
        for (let r = 0; r < n; r++) {
            for (let k = 0; k < Math.min(2, nComp); k++) {
                let sum = 0;
                for (let c = 0; c < p; c++) sum += centered[r][c] * eigs[k].vec[c];
                coords[r][k] = sum;
            }
        }
        return { coords, varRatio };
    }

    function _pack_features_robust(poolIdx, feature_cols, finalPool, pct_df, coords) {
        const row = ROWS[finalPool[poolIdx]];
        const raw_vals = {};
        const pct_vals = {};
        feature_cols.forEach(colName => {
            raw_vals[colName] = cleanVal(row[colName]);
            const p = pct_df[poolIdx] ? pct_df[poolIdx][colName] : null;
            pct_vals[colName] = (p !== undefined && p !== null) ? roundPy(p, 1) : null;
        });
        return {
            raw_features: raw_vals,
            percentiles: pct_vals,
            pca_x: coords[poolIdx] ? roundPy(coords[poolIdx][0], 4) : 0,
            pca_y: coords[poolIdx] ? roundPy(coords[poolIdx][1], 4) : 0
        };
    }

    function _serialize_player(row, extra) {
        const out = {};
        SERIAL_FIELDS.forEach(k => {
            if (row && Object.prototype.hasOwnProperty.call(row, k)) {
                out[k] = cleanVal(row[k]);
            }
        });
        out.row_idx = row && row._row_idx !== undefined ? row._row_idx : null;
        if (extra) Object.assign(out, extra);
        return out;
    }

    // ============ In-Browser Fetch Router ============
    window.fetch = async function (input, init) {
        const url = typeof input === "string" ? input : (input && input.url) || "";
        let parsed;
        try {
            parsed = new URL(url, location.href);
        } catch (_) {
            return nativeFetch(input, init);
        }

        if (/\/api\/(meta|search|similar)$/.test(parsed.pathname)) {
            try {
                let res;
                if (parsed.pathname.endsWith("/meta")) {
                    res = await apiMeta();
                } else if (parsed.pathname.endsWith("/search")) {
                    res = await apiSearch(parsed.searchParams);
                } else {
                    res = await apiSimilar(parsed.searchParams);
                }
                const status = res.__status || 200;
                const payload = res.__status ? res.error : res;
                return new Response(JSON.stringify(payload), {
                    status,
                    headers: { "Content-Type": "application/json" }
                });
            } catch (e) {
                console.error("Local API error:", e);
                return new Response(
                    JSON.stringify({ error: e.message || String(e) }),
                    { status: 500, headers: { "Content-Type": "application/json" } }
                );
            }
        }

        return nativeFetch(input, init);
    };

    window.__MP__ = {
        getDbError: () => dbError,
        getRowCount: () => ROWS.length,
        isReady: () => Boolean(initPromise) && !dbError && ROWS.length > 0
    };
})();