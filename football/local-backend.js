(function() {
    "use strict";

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
        "progressive_carries_p90", "tackles_p90", "clearances_p90", "recoveries_p90", 
        "blocked_shots_p90", "aerial_duels_won_p90", "ground_duels_won_p90", "duels_won_p90", 
        "accurate_passes_p90", "accurate_final_third_passes_p90", "accurate_crosses_p90", 
        "accurate_long_balls_p90", "accurate_through_balls_p90", "touches_p90", 
        "touches_in_opp_box_p90", "shots_total_p90", "shots_on_target_p90", 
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
        let r;
        if (diff === 0.5) {
            r = (fl % 2 === 0) ? fl : fl + 1;
        } else {
            r = Math.round(y);
        }
        return r / m;
    }

    function toNum(v) {
        if (v === null || v === undefined) return null;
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

    // ============ Fuzzy Logic ============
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
        return (la + lb - levenshtein(a, b)) / (la + lb) * 100;
    }

    function partialRatio(q, s) {
        if (!q || !s) return 0;
        if (q.length <= s.length) {
            const L = q.length;
            let best = 0;
            for (let start = 0; start + L <= s.length; start++) {
                const score = indelScore(q, s.substr(start, L));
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

    // ============ Database Engine ============
    let ROWS = [];
    let COLS = new Set();
    let initPromise = null;

    let dbError = null;
    async function initBackend() {
        if (initPromise) return initPromise;
        initPromise = (async () => {
            try {
                const SQL = await initSqlJs({ locateFile: f => "data/" + f });
                const resp = await fetch("data/players.db");
                if (!resp.ok) throw new Error("Could not load database: " + resp.status);
                const buf = new Uint8Array(await resp.arrayBuffer());
                const db = new SQL.Database(buf);
                const res = db.exec("SELECT * FROM players_current");
                db.close();
                if (!res.length) { ROWS = []; return; }
                const { columns, values } = res[0];
                COLS = new Set(columns);
                ROWS = values.map(row => {
                    const o = {};
                    columns.forEach((c, i) => o[c] = row[i]);
                    return o;
                });
            } catch (e) {
                dbError = e.message;
                console.error(dbError);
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

    function findCol(pool, options) {
        for (const opt of options) {
            if (COLS.has(opt)) return opt;
        }
        return null;
    }

    // ============ API Logic ============
    async function apiMeta() {
        await initBackend().catch(() => {});
        const leagueCounts = new Map();
        ROWS.forEach(r => {
            const l = r.standard_league;
            if (l != null && l !== "") leagueCounts.set(l, (leagueCounts.get(l) || 0) + 1);
        });
        const leagues = Array.from(leagueCounts.entries())
            .sort((a, b) => a[0].localeCompare(b[0]))
            .map(e => ({ name: e[0], count: e[1] }));
        
        const positions = Array.from(new Set(ROWS.filter(r => r.position != null && r.position !== "").map(r => String(r.position).trim())))
            .sort();
        
        let updatedAt = null;
        for (const r of ROWS) {
            if (r.updated_at_utc != null) { updatedAt = String(r.updated_at_utc); break; }
        }

        return {
            total_players: ROWS.length,
            leagues,
            positions,
            updated_at_utc: updatedAt
        };
    }

    async function apiSearch(params) {
        await initBackend().catch(() => {});
        const q = (params.get("q") || "").trim();
        const league_filter = (params.get("league") || "").trim();
        const limit = Math.min(parseInt(params.get("limit") || 25), 60);

        let poolIdx = ROWS.map((_, i) => i);
        if (league_filter && COLS.has("standard_league")) {
            poolIdx = poolIdx.filter(i => ROWS[i].standard_league === league_filter);
        }

        if (!q) {
            return { players: poolIdx.sort(minutesDescCmp).slice(0, limit).map(i => _serialize_player(ROWS[i])) };
        }

        const qn = normalizeName(q);
        const hits = poolIdx.filter(i => {
            const nn = ROWS[i].name_norm;
            return nn != null && String(nn).includes(qn);
        }).sort(minutesDescCmp).slice(0, limit);

        if (hits.length < limit) {
            const seen = new Set(hits);
            const choices = poolIdx.map(i => ROWS[i].name_norm);
            const fuzzy = process.extract(qn, choices, { limit }, { scorer: fuzz.WRatio });
            const extra_indices = [];
            for (const [_, score, pos] of fuzzy) {
                if (score >= 55 && !seen.has(pos)) {
                    extra_indices.push(pos);
                }
            }
            if (extra_indices.length) {
                const all = [...hits, ...extra_indices].slice(0, limit);
                return { players: all.map(i => _serialize_player(ROWS[i])) };
            }
            return { players: hits.map(i => _serialize_player(ROWS[i])) };
        }
        return { players: hits.map(i => _serialize_player(ROWS[i])) };
    }

    async function apiSimilar(params) {
        await initBackend().catch(() => {});
        const playerIdParam = params.get("player_id");
        const query_param = (params.get("q") || "").trim();
        let topN = parseInt(params.get("top_n") || "12");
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

        const leagues_raw = (params.get("leagues") || "").trim();
        const pool_leagues = leagues_raw ? leagues_raw.split(",").map(x => x.trim()).filter(Boolean) : null;

        let targetIdx = -1;
        if (playerIdParam && COLS.has("player_id")) {
            const want = String(playerIdParam);
            for (let i = 0; i < ROWS.length; i++) {
                const v = ROWS[i].player_id;
                if (v != null && String(v) === want) { targetIdx = i; break; }
            }
        }

        if (targetIdx === -1) {
            if (!query_param) return { __status: 400, error: { error: "Provide player_id or q" } };
            const qn = normalizeName(query_param);
            let exact = [];
            if (COLS.has("name_norm")) {
                for (let i = 0; i < ROWS.length; i++) {
                    const nn = ROWS[i].name_norm;
                    if (nn != null && String(nn) === qn) exact.push(i);
                }
            }
            if (exact.length) {
                exact.sort(minutesDescCmp);
                targetIdx = exact[0];
            } else {
                const choices = ROWS.map(r => r.name_norm);
                const res = process.extractOne(qn, choices, { scorer: fuzz.WRatio });
                if (!res || res[1] < 55) return { __status: 404, error: { error: `Player '${query_param}' not found` } };
                targetIdx = res[2];
            }
        }

        const target_row = ROWS[targetIdx];
        let pool = ROWS.map((_, i) => i);

        const league_col = findCol(pool, ["standard_league", "league"]);
        if (pool_leagues && pool_leagues.length && league_col) {
            const allowed = new Set(pool_leagues);
            pool = pool.filter(i => allowed.has(ROWS[i][league_col]) || i === targetIdx);
        }

        if (COLS.has("minutes_played") && minMinutes > 0) {
            pool = pool.filter(i => minutesOf(i) >= minMinutes || i === targetIdx);
        }

        if (samePosition && COLS.has("position") && target_row.position != null) {
            const tpos = String(target_row.position).trim();
            pool = pool.filter(i => (ROWS[i].position == null ? "" : String(ROWS[i].position).trim()) === tpos || i === targetIdx);
        }

        if (pool.length < 2) return { __status: 400, error: { error: "Not enough players remain after filters. Lower min minutes or widen leagues." } };

        const per90_cols = PER90_METRICS.filter(c => COLS.has(c));
        const physRaw = PHYSICAL_METRICS.filter(c => COLS.has(c));
        let phys_cols = [...physRaw];
        if (phys_cols.includes("height") && phys_cols.includes("sofifa_height")) phys_cols = phys_cols.filter(c => c !== "sofifa_height");
        if (phys_cols.includes("weight") && phys_cols.includes("sofifa_weight")) phys_cols = phys_cols.filter(c => c !== "sofifa_weight");

        const feature_cols = [...per90_cols, ...phys_cols];
        if (!feature_cols.length) return { __status: 400, error: { error: "No valid per-90 or physical metrics available for this player." } };

        let X_raw = pool.map(i => feature_cols.map(c => toNum(ROWS[i][c])));
        const cov = X_raw.map(row => {
            let count = 0;
            for (let c = 0; c < feature_cols.length; c++) if (row[c] !== null) count++;
            return count / feature_cols.length;
        });

        let filteredPool = pool.filter((_, idx) => cov[idx] >= 0.5 || pool[idx] === targetIdx);
        let finalPool = filteredPool.map(i => pool[i]);
        let finalX_raw = filteredPool.map(i => X_raw[i]);

        if (finalPool.length < 2) return { __status: 400, error: { error: "Not enough players with matching metrics after coverage filter." } };

        // Imputation
        let X_imputed = finalX_raw.map(row => row.map((val, c) => {
            if (val !== null) return val;
            const vals = finalX_raw.map(r => r[c]).filter(v => v !== null);
            if (vals.length === 0) return 0;
            if (vals.length % 2 === 0) return (vals[vals.length/2-1] + vals[vals.length/2]) / 2;
            return vals[Math.floor(vals.length/2)];
        }));

        // Scaling
        let X_scaled = X_imputed.map(row => row.map((val, c) => {
            const vals = finalX_raw.map(r => r[c]).filter(v => v !== null);
            const mean = vals.reduce((a,b) => a+b, 0) / vals.length;
            const variance = vals.reduce((a,b) => a + Math.pow(b-mean, 2), 0) / vals.length;
            const std = Math.sqrt(variance);
            if (std === 0) return val - mean;
            return (val - mean) / std;
        }));

        if (physicalWeight !== 1.0 && phys_cols.length) {
            const weights = new Array(feature_cols.length).fill(1.0);
            for(let i=0; i<phys_cols.length; i++) weights[per90_cols.length + i] = physicalWeight;
            X_scaled = X_scaled.map(row => row.map((val, c) => val * Math.sqrt(weights[c])));
        }

        const tpos_idx = finalPool.indexOf(targetIdx);
        const t_vec = X_scaled[tpos_idx];

        let scores = [];
        if (metric === "euclidean") {
            const dists = X_scaled.map(row => {
                let sum = 0;
                for(let c=0; c<row.length; c++) sum += Math.pow(row[c] - t_vec[c], 2);
                return Math.sqrt(sum);
            });
            scores = dists.map(d => 100.0 / (1.0 + d));
        } else {
            const cos_sims = X_scaled.map(row => {
                let dot = 0, n1 = 0, n2 = 0;
                for(let c=0; c<row.length; c++) {
                    dot += row[c] * t_vec[c];
                    n1 += row[c] * row[c];
                    n2 += t_vec[c] * t_vec[c];
                }
                if (n1 === 0 || n2 === 0) return 0;
                return dot / (Math.sqrt(n1) * Math.sqrt(n2));
            });
            scores = cos_sims.map(s => ((s + 1.0) / 2.0) * 100.0);
        }
        scores = scores.map(s => roundPy(s, 2));

        const n_comp = Math.min(2, feature_cols.length, finalPool.length);
        const coords = performPCA(X_scaled, n_comp);
        const var_ratio = n_comp === 1 ? [roundPy(coords[0][0]*100, 1), 0.0] : [roundPy(coords[0][0]*100, 1), roundPy(coords[1][0]*100, 1)];

        const pool_data = finalPool.map(i => ({...ROWS[i]}));
        pool_data.forEach((r, idx) => {
            r.similarity_pct = scores[idx];
            r.pca_x = roundPy(coords[idx][0], 4);
            r.pca_y = roundPy(coords[idx][1], 4);
        });

        const target_payload = _serialize_player(pool_data[tpos_idx], _pack_features_robust(targetIdx, feature_cols, finalX_raw, pct_df_mock(finalX_raw, feature_cols), coords));
        // Wait, I need pct_df. Let's compute it for the pool.
        const pct_df_mock = (X_raw_p, f_cols) => {
            const results = {};
            f_cols.forEach(c => {
                const vals = X_raw_p.map(r => r[c]).filter(v => v !== null);
                if (vals.length === 0) { results[""] = null; }
                else {
                    const sorted = [...vals].sort((a,b) => a-b);
                    // Use the result of ranking for each row in the pool
                    // But the frontend needs a map of row index -> percentile
                    // Since we are in a loop, let's just compute the percentile for the specific targetIdx later.
                }
            });
        };
        // Let me just simplify: I'll compute the pct_df for the finalPool.
        
        const actual_pct_df = {};
        for(let i=0; i<finalPool.length; i++) actual_pct_df[i] = {};
        for(let c=0; c<feature_cols.length; c++) {
            const vals = finalX_raw.map(r => r[c]).filter(v => v !== null);
            if (vals.length === 0) {
                for(let i=0; i<finalPool.length; i++) actual_pct_df[i][c] = null;
            } else {
                const sorted = [...vals].sort((a,b) => a-b);
                for(let i=0; i<finalPool.length; i++) {
                    const v = finalX_raw[i][c];
                    if (v === null) {
                        actual_pct_df[i][c] = null;
                    } else {
                        let count = 0;
                        for(let val of vals) if(val < v) count++;
                        let matches = 0;
                        for(let val of vals) if(val === v) matches++;
                        const avgRank = count + (matches + 1) / 2;
                        actual_pct_df[i][c] = roundPy((avgRank / vals.length) * 100, 1);
                    }
                }
            }
        }

        const target_payload_final = _serialize_player(pool_data[tpos_idx], _pack_features_robust(targetIdx, feature_cols, finalX_raw, actual_pct_df, coords));
        target_payload_final.similarity_pct = 100.0;

        const top_ids = new Set();
        const candidates = pool_data.filter((_, i) => i !== tpos_idx).sort((a, b) => b.similarity_pct - a.similarity_pct);
        const top_df = candidates.slice(0, topN);
        top_df.forEach(r => top_ids.add(r.player_id));

        const matches_payload = top_df.map((r, rank) => {
            const extra = _pack_features_robust(pool_data.indexOf(r), feature_cols, finalX_raw, actual_pct_df, coords);
            extra.similarity_pct = r.similarity_pct;
            extra.rank = rank + 1;
            return _serialize_player(r, extra);
        });

        const galaxy = pool_data.map((r, idx) => ({
            player_id: _clean_val(r.player_id),
            player: r.player,
            team: r.team,
            league: r.standard_league,
            position: r.position,
            minutes_played: _clean_val(r.minutes_played),
            similarity_pct: r.similarity_pct,
            x: r.pca_x,
            y: r.pca_y,
            is_target: r.player_id === target_row.player_id,
            is_top: top_ids.has(r.player_id)
        }));

        return {
            target: target_payload_final,
            matches: matches_payload,
            feature_cols,
            per90_cols,
            phys_cols,
            feature_labels: Object.fromEntries(feature_cols.map(c => [c, FEATURE_LABELS[c] || c])),
            radar_axes,
            pool_size: pool_data.length,
            pca_variance: var_ratio,
            galaxy
        };
    }

    function performPCA(X, n_comp) {
        const p = X[0].length;
        const n = X.length;
        const means = new Array(p).fill(0);
        for(let c=0; c<p; c++) {
            for(let r=0; r<n; r++) means[c] += X[r][c];
            means[c] /= n;
        }
        const centered = X.map(row => row.map((v, c) => v - means[c]));
        const S = Array.from({length: p}, () => new Array(p).fill(0));
        for(let a=0; a<p; a++) {
            for(let b=0; b<p; b++) {
                for(let r=0; r<n; r++) S[a][b] += centered[r][a] * centered[r][b];
                S[a][b] /= (n - 1);
            }
        }
        let V = Array.from({length: p}, (_, i) => Array.from({length: p}, (_, j) => i === j ? 1 : 0));
        let A = S.map(r => [...r]);
        for (let sweep = 0; sweep < 50; sweep++) {
            let maxOff = 0;
            let pi = 0, pj = 0;
            for(let i=0; i<p; i++) {
                for(let j=i+1; j<p; j++) {
                    if(Math.abs(A[i][j]) > maxOff) { maxOff = Math.abs(A[i][j]); pi = i; pj = j; }
                }
            }
            if (maxOff < 1e-9) break;
            const theta = 0.5 * Math.atan2(2 * A[pi][pj], A[pi][pi] - A[pj][pj]);
            const c = Math.cos(theta), s = Math.sin(theta);
            for(let i=0; i<p; i++) {
                const vip = V[i][pi], vjp = V[i][pj];
                V[i][pi] = c * vip + s * vjp;
                V[i][pj] = -s * vip + c * vjp;
            }
            const appi = A[pi][pi], appj = A[pj][pj], appij = A[pi][pj];
            A[pi][pi] = c*c*appi + 2*s*c*appij + s*s*appj;
            A[pj][pj] = s*s*appi - 2*s*c*appij + c*c*appj;
            A[pi][pj] = A[pj][pi] = 0;
            for(let i=0; i<p; i++) {
                if(i !== pi && i !== pj) {
                    const aip = A[i][pi], ajp = A[i][pj];
                    A[i][pi] = c*aip + s*ajp;
                    A[i][pj] = -s*aip + c*ajp;
                    A[pi][i] = A[i][pi];
                    A[pj][i] = A[i][pj];
                }
            }
        }
        const eigs = [];
        for(let i=0; i<p; i++) eigs.push({val: A[i][i], vec: V.map(row => row[i])});
        eigs.sort((a, b) => b.val - a.val);
        const coords = new Array(n).fill(0).map(() => new Array(n_comp));
        for(let r=0; r<n; r++) {
            for(let k=0; k<n_comp; k++) {
                let sum = 0;
                for(let c=0; c<p; c++) sum += centered[r][c] * eigs[k].vec[c];
                coords[r][k] = sum;
            }
        }
        return coords;
    }

    function _pack_features_robust(idx, feature_cols, X_raw_pool, pct_df, coords) {
        const row = ROWS[idx];
        const raw_vals = {};
        feature_cols.forEach(c => { raw_vals[c] = cleanVal(row[c]); });
        const pct_vals = {};
        feature_cols.forEach(c => {
            const p = pct_df[idx] ? pct_df[idx][c] : null;
            pct_vals[c] = p !== undefined && p !== null ? roundPy(p, 1) : null;
        });
        return {
            raw_features: raw_vals,
            percentiles: pct_vals,
            pca_x: coords[idx] ? roundPy(coords[idx][0], 4) : 0,
            pca_y: coords[idx] ? roundPy(coords[idx][1], 4) : 0
        };
    }

    function _serialize_player(row, extra) {
        const fields = SERIAL_FIELDS;
        const out = {};
        fields.forEach(k => { if (row && row.hasOwnProperty(k)) out[k] = cleanVal(row[k]); });
        out["row_idx"] = row ? row.name : null;
        if (extra) Object.assign(out, extra);
        return out;
    }

    const nativeFetch = window.fetch ? window.fetch.bind(window) : null;
    window.fetch = async function(input, init) {
        try {
            const url = typeof input === "string" ? input : (input && input.url) || "";
            const path = new URL(url, location.href).pathname;
            if (/\/api\/(meta|search|similar)$/.test(path)) {
                const params = new URL(url, location.href).searchParams;
                await initBackend().catch(() => {});
                if (path.endsWith("/meta")) {
                    const res = await apiMeta();
                    return new Response(JSON.stringify(res), {
                        status: 200, headers: { "Content-Type": "application/json" }
                    });
                }
                if (path.endsWith("/search")) {
                    const res = await apiSearch(params);
                    return new Response(JSON.stringify(res), {
                        status: res.__status || 200, headers: { "Content-Type": "application/json" }
                    });
                }
                if (path.endsWith("/similar")) {
                    const res = await apiSimilar(params);
                    return new Response(JSON.stringify(res), {
                        status: res.__status || 200, headers: { "Content-Type": "application/json" }
                    });
                }
            }
        } catch (e) {
            console.error("Fetch interceptor error:", e);
        }
        return nativeFetch ? nativeFetch(input, init) : Promise.reject(e);
    };

    // Small debug hook so the UI can surface why the database failed to load.
    window.__MP__ = {
        getDbError: () => dbError,
        getRowCount: () => ROWS.length,
        isReady: () => Boolean(initPromise) && !dbError && ROWS.length > 0
    };
})();
