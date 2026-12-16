#!/usr/bin/env python3
"""Independent Python stdlib 60-digit Decimal parity verifier for EarnErer V4 Decision Lab.

Verifies exact mathematical parity between independent 60-digit Decimal implementations
and the browser JavaScript engines in `src/js/decision_lab.js` across:
  - Canonical synthetic presets for all 3 modules
  - Boundary / edge / zero-denominator / invalid / negative-input cases
  - Large-number (up to 1e14) and tiny-fraction cases
  - Seeded randomized property tests (150 cases per module = 450 random vectors)

Zero third-party packages required (Python stdlib + local Node.js).
"""
import argparse
import decimal
from decimal import Decimal
import json
import math
import pathlib
import random
import subprocess
import sys

decimal.getcontext().prec = 60

ROOT = pathlib.Path(__file__).resolve().parents[1]
MAX_LAB_FINITE = Decimal("1e15")
D0 = Decimal("0")
D100 = Decimal("100")
D365 = Decimal("365")
POOL_EXPANSION_MULTIPLIERS = [Decimal("1"), Decimal("1.25"), Decimal("1.5"), Decimal("2"), Decimal("3")]
DILUTION_TVL_INFLOW_PCTS = [Decimal("0"), Decimal("25"), Decimal("50"), Decimal("100")]
DILUTION_PRICE_STRESS_PCTS = [Decimal("-50"), Decimal("-25"), Decimal("0"), Decimal("25")]
UNLOCK_SELL_THROUGH_PCTS = [Decimal("25"), Decimal("50"), Decimal("100")]
UNLOCK_BUYBACK_SCENARIOS = [
    ("bear", Decimal("0.5")),
    ("base", Decimal("1.0")),
    ("bull", Decimal("1.25")),
]


def _to_dec(v):
    if v is None or v == "" or isinstance(v, bool):
        return None
    if isinstance(v, float) and (math.isnan(v) or math.isinf(v)):
        return None
    try:
        d = Decimal(str(v))
    except (decimal.InvalidOperation, ValueError):
        return None
    if not d.is_finite():
        return None
    return d


def _check_nonneg_bounds(vals):
    for v in vals:
        if v is None or abs(v) > MAX_LAB_FINITE:
            return "invalid_number"
        if v < D0:
            return "negative_input"
    return None


def calc_airdrop_ev_decimal(raw):
    mode = raw.get("mode")
    if mode not in ("tvl", "points"):
        return {"valid": False, "errorCode": "invalid_mode"}

    fdv_bear = _to_dec(raw.get("fdvBear"))
    fdv_base = _to_dec(raw.get("fdvBase"))
    fdv_bull = _to_dec(raw.get("fdvBull"))
    comm_pct = _to_dec(raw.get("communitySharePct"))
    user_cap = _to_dec(raw.get("userCapital"))
    days = _to_dec(raw.get("durationDays"))
    friction = _to_dec(raw.get("frictionUsd"))
    opp_apr = _to_dec(raw.get("oppCostAprPct"))
    total_pool = _to_dec(raw.get("totalPoolTvl")) if mode == "tvl" else _to_dec(raw.get("totalPoints"))
    user_amt = user_cap if mode == "tvl" else _to_dec(raw.get("userPoints"))

    err = _check_nonneg_bounds([fdv_bear, fdv_base, fdv_bull, comm_pct, user_cap, days, friction, opp_apr, total_pool, user_amt])
    if err:
        return {"valid": False, "errorCode": err}
    if comm_pct > D100:
        return {"valid": False, "errorCode": "share_pct_gt_100"}
    if days <= D0 or days > Decimal("36500"):
        return {"valid": False, "errorCode": "invalid_duration"}
    if total_pool <= D0:
        return {"valid": False, "errorCode": "zero_pool_tvl" if mode == "tvl" else "zero_total_points"}
    if user_amt > total_pool:
        return {"valid": False, "errorCode": "user_exceeds_pool" if mode == "tvl" else "user_exceeds_points"}

    share_frac = user_amt / total_pool
    share_pct = share_frac * D100
    dist_frac = comm_pct / D100
    opp_cost = user_cap * (opp_apr / D100) * (days / D365)
    total_drag = opp_cost + friction
    eff_share = dist_frac * share_frac
    break_even_fdv = (total_drag / eff_share) if eff_share > D0 else None

    def eval_sc(fdv):
        gross = fdv * eff_share
        net_fric = gross - friction
        net_opp = gross - total_drag
        period_ret = ((net_fric / user_cap) * D100) if user_cap > D0 else None
        ann_ret = ((net_fric / user_cap) * (D365 / days) * D100) if user_cap > D0 else None
        return {
            "fdv": fdv,
            "grossUsd": gross,
            "netAfterFrictionUsd": net_fric,
            "netVsOppCostUsd": net_opp,
            "periodReturnPct": period_ret,
            "annualizedReturnPct": ann_ret,
        }

    sensitivity = []
    for mult in POOL_EXPANSION_MULTIPLIERS:
        adj_pool = total_pool * mult
        adj_share = user_amt / adj_pool
        adj_eff = dist_frac * adj_share

        def cell(fdv):
            g = fdv * adj_eff
            return {
                "fdv": fdv,
                "grossUsd": g,
                "netAfterFrictionUsd": g - friction,
                "netVsOppCostUsd": g - total_drag,
            }

        sensitivity.append({
            "poolMultiplier": mult,
            "adjustedPool": adj_pool,
            "adjustedSharePct": adj_share * D100,
            "bear": cell(fdv_bear),
            "base": cell(fdv_base),
            "bull": cell(fdv_bull),
        })

    return {
        "valid": True,
        "errorCode": None,
        "mode": mode,
        "userShareFraction": share_frac,
        "userSharePct": share_pct,
        "distFraction": dist_frac,
        "oppCostUsd": opp_cost,
        "frictionUsd": friction,
        "totalDragUsd": total_drag,
        "breakEvenFdv": break_even_fdv,
        "scenarios": {
            "bear": eval_sc(fdv_bear),
            "base": eval_sc(fdv_base),
            "bull": eval_sc(fdv_bull),
        },
        "sensitivity": sensitivity,
    }


def calc_incentive_dilution_decimal(raw):
    cur_tvl = _to_dec(raw.get("currentPoolTvl"))
    org_apr = _to_dec(raw.get("organicBaseAprPct"))
    daily_bud = _to_dec(raw.get("dailyIncentiveBudgetUsd"))
    user_dep = _to_dec(raw.get("userDepositUsd"))
    days = _to_dec(raw.get("holdingDays"))
    fric_pct = _to_dec(raw.get("frictionPct"))
    raw_stress = raw.get("priceStressPcts")
    stress_list = [_to_dec(x) for x in raw_stress] if isinstance(raw_stress, list) and raw_stress else list(DILUTION_PRICE_STRESS_PCTS)

    err = _check_nonneg_bounds([cur_tvl, org_apr, daily_bud, user_dep, days, fric_pct])
    if err:
        return {"valid": False, "errorCode": err}
    if user_dep <= D0:
        return {"valid": False, "errorCode": "zero_user_deposit"}
    if days <= D0 or days > Decimal("36500"):
        return {"valid": False, "errorCode": "invalid_duration"}
    if fric_pct > D100:
        return {"valid": False, "errorCode": "friction_gt_100"}
    if any(p is None or p < Decimal("-100") or p > Decimal("1000") for p in stress_list):
        return {"valid": False, "errorCode": "invalid_price_stress"}

    ann_bud = daily_bud * D365
    post_tvl = cur_tvl + user_dep
    user_share_frac = user_dep / post_tvl
    user_share_pct = user_share_frac * D100
    pre_inc_apr = ((ann_bud / cur_tvl) * D100) if cur_tvl > D0 else None
    post_inc_apr = (ann_bud / post_tvl) * D100
    self_drop = (post_inc_apr - pre_inc_apr) if pre_inc_apr is not None else None
    self_rel = (((post_inc_apr - pre_inc_apr) / pre_inc_apr) * D100) if (pre_inc_apr is not None and pre_inc_apr > D0) else None

    pre_tot_apr = (org_apr + pre_inc_apr) if pre_inc_apr is not None else None
    post_tot_apr = org_apr + post_inc_apr
    org_share = ((org_apr / post_tot_apr) * D100) if post_tot_apr > D0 else None
    inc_share = ((post_inc_apr / post_tot_apr) * D100) if post_tot_apr > D0 else None

    org_usd = user_dep * (org_apr / D100) * (days / D365)
    inc_usd = user_dep * (post_inc_apr / D100) * (days / D365)
    fric_usd = user_dep * (fric_pct / D100)
    gross_usd = org_usd + inc_usd
    net_usd = gross_usd - fric_usd
    net_ret_pct = (net_usd / user_dep) * D100
    eff_net_apr = (net_usd / user_dep) * (D365 / days) * D100

    daily_org = (user_dep * (org_apr / D100)) / D365
    daily_inc = daily_bud * user_share_frac
    daily_gross = daily_org + daily_inc
    be_days = D0 if fric_usd == D0 else ((fric_usd / daily_gross) if daily_gross > D0 else None)

    price_scenarios = []
    for sp in stress_list:
        mult = Decimal("1") + sp / D100
        s_inc_apr = post_inc_apr * mult
        s_tot_apr = org_apr + s_inc_apr
        s_inc_usd = inc_usd * mult
        s_net_usd = org_usd + s_inc_usd - fric_usd
        s_net_ret = (s_net_usd / user_dep) * D100
        s_eff_apr = (s_net_usd / user_dep) * (D365 / days) * D100
        s_daily_g = daily_org + daily_inc * mult
        s_be = D0 if fric_usd == D0 else ((fric_usd / s_daily_g) if s_daily_g > D0 else None)
        price_scenarios.append({
            "priceStressPct": sp,
            "stressedIncentiveAprPct": s_inc_apr,
            "stressedTotalAprPct": s_tot_apr,
            "stressedIncentiveUsd": s_inc_usd,
            "stressedNetUsd": s_net_usd,
            "stressedNetReturnPct": s_net_ret,
            "stressedEffectiveAprPct": s_eff_apr,
            "stressedBreakEvenDays": s_be,
        })

    matrix = []
    for ex_pct in DILUTION_TVL_INFLOW_PCTS:
        sc_tvl = post_tvl * (Decimal("1") + ex_pct / D100)
        cells = []
        for sp in stress_list:
            mult = Decimal("1") + sp / D100
            sc_inc_apr = ((ann_bud * mult) / sc_tvl) * D100
            sc_inc_usd = user_dep * (sc_inc_apr / D100) * (days / D365)
            sc_net_usd = org_usd + sc_inc_usd - fric_usd
            sc_net_ret = (sc_net_usd / user_dep) * D100
            sc_eff_apr = (sc_net_usd / user_dep) * (D365 / days) * D100
            cells.append({
                "priceStressPct": sp,
                "scenarioIncentiveAprPct": sc_inc_apr,
                "scenarioIncentiveUsd": sc_inc_usd,
                "scenarioNetUsd": sc_net_usd,
                "scenarioNetReturnPct": sc_net_ret,
                "scenarioEffectiveAprPct": sc_eff_apr,
            })
        matrix.append({"extraTvlPct": ex_pct, "scenarioTvl": sc_tvl, "cells": cells})

    return {
        "valid": True,
        "errorCode": None,
        "annualIncentiveBudgetUsd": ann_bud,
        "postEntryPoolTvl": post_tvl,
        "userPoolSharePct": user_share_pct,
        "preEntryIncentiveAprPct": pre_inc_apr,
        "postEntryIncentiveAprPct": post_inc_apr,
        "selfDilutionAprDropPp": self_drop,
        "selfDilutionRelativePct": self_rel,
        "preEntryTotalAprPct": pre_tot_apr,
        "postEntryTotalAprPct": post_tot_apr,
        "organicSharePct": org_share,
        "incentiveSharePct": inc_share,
        "organicPeriodUsd": org_usd,
        "incentivePeriodUsd": inc_usd,
        "frictionUsd": fric_usd,
        "grossPeriodUsd": gross_usd,
        "netPeriodUsd": net_usd,
        "netPeriodReturnPct": net_ret_pct,
        "effectiveNetAprPct": eff_net_apr,
        "dailyOrganicUsd": daily_org,
        "dailyIncentiveUsd": daily_inc,
        "dailyGrossUsd": daily_gross,
        "breakEvenDays": be_days,
        "priceScenarios": price_scenarios,
        "matrix": matrix,
    }


def calc_unlock_buyback_decimal(raw):
    circ = _to_dec(raw.get("circulatingSupply"))
    total = _to_dec(raw.get("totalSupply"))
    px = _to_dec(raw.get("referencePriceUsd"))
    days = _to_dec(raw.get("periodDays"))
    unlock_tok = _to_dec(raw.get("unlockTokens"))
    bb_usd = _to_dec(raw.get("buybackBudgetUsd"))
    raw_sell = raw.get("sellThroughPcts")
    sell_list = [_to_dec(x) for x in raw_sell] if isinstance(raw_sell, list) and raw_sell else list(UNLOCK_SELL_THROUGH_PCTS)

    err = _check_nonneg_bounds([circ, total, px, days, unlock_tok, bb_usd])
    if err:
        return {"valid": False, "errorCode": err}
    if circ <= D0:
        return {"valid": False, "errorCode": "zero_circulating"}
    if total <= D0:
        return {"valid": False, "errorCode": "zero_total_supply"}
    if circ > total:
        return {"valid": False, "errorCode": "circulating_exceeds_total"}
    if days <= D0 or days > Decimal("36500"):
        return {"valid": False, "errorCode": "invalid_duration"}
    if any(p is None or p < D0 or p > D100 for p in sell_list):
        return {"valid": False, "errorCode": "invalid_sell_through"}

    float_pct = (circ / total) * D100
    post_circ = circ + unlock_tok
    exceeds = post_circ > total
    post_float = (post_circ / total) * D100
    circ_mcap = circ * px
    fdv = total * px
    circ_dil = (unlock_tok / circ) * D100
    ann_dil = circ_dil * (D365 / days)
    unlock_usd = unlock_tok * px
    gap_usd = bb_usd - unlock_usd
    cov_pct = ((bb_usd / unlock_usd) * D100) if unlock_usd > D0 else None
    imp_bb_tok = (bb_usd / px) if px > D0 else None

    matrix = []
    for sp in sell_list:
        s_tok = unlock_tok * (sp / D100)
        s_usd = unlock_usd * (sp / D100)
        row = {
            "sellThroughPct": sp,
            "stressedSellTokens": s_tok,
            "stressedSellUsd": s_usd,
        }
        for key, fac in UNLOCK_BUYBACK_SCENARIOS:
            eff_bb = bb_usd * fac
            net_bal = eff_bb - s_usd
            c_pct = ((eff_bb / s_usd) * D100) if s_usd > D0 else None
            p_mcap = ((net_bal / circ_mcap) * D100) if circ_mcap > D0 else None
            row[key] = {
                "buybackFactor": fac,
                "effectiveBuybackUsd": eff_bb,
                "netNominalBalanceUsd": net_bal,
                "coveragePct": c_pct,
                "pressurePctOfCircMcap": p_mcap,
            }
        matrix.append(row)

    return {
        "valid": True,
        "errorCode": None,
        "accountingBasis": "GROSS_NOMINAL_ONLY",
        "floatPct": float_pct,
        "postUnlockCirculating": post_circ,
        "postUnlockFloatPct": post_float,
        "unlockExceedsLocked": exceeds,
        "circulatingMcapUsd": circ_mcap,
        "fdvUsd": fdv,
        "circulatingDilutionPct": circ_dil,
        "annualizedDilutionPct": ann_dil,
        "unlockNominalUsd": unlock_usd,
        "grossNominalGapUsd": gap_usd,
        "buybackCoveragePct": cov_pct,
        "impliedBuybackTokens": imp_bb_tok,
        "matrix": matrix,
    }


def _assert_parity(py_val, js_val, path="root", rel_tol=1e-11, abs_tol=1e-9):
    if py_val is None:
        if js_val is not None:
            raise AssertionError(f"Parity mismatch at {path}: py=None vs js={js_val!r}")
        return
    if isinstance(py_val, bool):
        if py_val is not js_val:
            raise AssertionError(f"Parity mismatch at {path}: py={py_val!r} vs js={js_val!r}")
        return
    if isinstance(py_val, str):
        if py_val != js_val:
            raise AssertionError(f"Parity mismatch at {path}: py={py_val!r} vs js={js_val!r}")
        return
    if isinstance(py_val, Decimal):
        if not isinstance(js_val, (int, float)) or isinstance(js_val, bool):
            raise AssertionError(f"Type mismatch at {path}: py=Decimal({py_val}) vs js={js_val!r}")
        p_f = float(py_val)
        diff = abs(p_f - float(js_val))
        tol = max(abs_tol, rel_tol * max(abs(p_f), abs(float(js_val))))
        if diff > tol:
            raise AssertionError(f"Numeric parity mismatch at {path}: py={p_f!r} vs js={js_val!r} (diff={diff}, tol={tol})")
        return
    if isinstance(py_val, list):
        if not isinstance(js_val, list) or len(py_val) != len(js_val):
            raise AssertionError(f"List length mismatch at {path}: py={len(py_val)} vs js={len(js_val) if isinstance(js_val, list) else type(js_val)}")
        for i, (pv, jv) in enumerate(zip(py_val, js_val)):
            _assert_parity(pv, jv, f"{path}[{i}]", rel_tol, abs_tol)
        return
    if isinstance(py_val, dict):
        if not isinstance(js_val, dict):
            raise AssertionError(f"Dict mismatch at {path}: js is {type(js_val)}")
        for k, pv in py_val.items():
            if k not in js_val:
                raise AssertionError(f"Missing JS key {path}.{k}")
            _assert_parity(pv, js_val[k], f"{path}.{k}", rel_tol, abs_tol)
        return
    raise AssertionError(f"Unhandled type at {path}: {type(py_val)}")


def _build_vectors(seed=20261216, random_per_module=150):
    rng = random.Random(seed)
    vectors = []

    # 1. Canonical + boundary vectors for Module 1 (airdrop)
    airdrop_cases = [
        {"mode": "tvl", "fdvBear": 50e6, "fdvBase": 150e6, "fdvBull": 400e6, "communitySharePct": 5, "totalPoolTvl": 50e6, "userCapital": 10000, "durationDays": 90, "frictionUsd": 25, "oppCostAprPct": 4.5},
        {"mode": "points", "fdvBear": 20e6, "fdvBase": 100e6, "fdvBull": 300e6, "communitySharePct": 8, "totalPoints": 100e6, "userPoints": 25000, "userCapital": 5000, "durationDays": 60, "frictionUsd": 15, "oppCostAprPct": 5},
        # Zero/edge/invalid cases
        {"mode": "tvl", "fdvBear": 50e6, "fdvBase": 150e6, "fdvBull": 400e6, "communitySharePct": 5, "totalPoolTvl": 0, "userCapital": 10000, "durationDays": 90, "frictionUsd": 25, "oppCostAprPct": 4.5},
        {"mode": "points", "fdvBear": 50e6, "fdvBase": 150e6, "fdvBull": 400e6, "communitySharePct": 5, "totalPoints": 0, "userPoints": 100, "userCapital": 1000, "durationDays": 90, "frictionUsd": 25, "oppCostAprPct": 4.5},
        {"mode": "tvl", "fdvBear": 50e6, "fdvBase": 150e6, "fdvBull": 400e6, "communitySharePct": 5, "totalPoolTvl": 50e6, "userCapital": 10000, "durationDays": 0, "frictionUsd": 25, "oppCostAprPct": 4.5},
        {"mode": "tvl", "fdvBear": -1, "fdvBase": 150e6, "fdvBull": 400e6, "communitySharePct": 5, "totalPoolTvl": 50e6, "userCapital": 10000, "durationDays": 90, "frictionUsd": 25, "oppCostAprPct": 4.5},
        {"mode": "tvl", "fdvBear": 10e6, "fdvBase": 20e6, "fdvBull": 30e6, "communitySharePct": 0, "totalPoolTvl": 10e6, "userCapital": 1000, "durationDays": 30, "frictionUsd": 10, "oppCostAprPct": 5},
        {"mode": "tvl", "fdvBear": 10e6, "fdvBase": 20e6, "fdvBull": 30e6, "communitySharePct": 10, "totalPoolTvl": 10e6, "userCapital": 0, "durationDays": 30, "frictionUsd": 10, "oppCostAprPct": 5},
        {"mode": "tvl", "fdvBear": 10e6, "fdvBase": 20e6, "fdvBull": 30e6, "communitySharePct": 10, "totalPoolTvl": 1000, "userCapital": 2000, "durationDays": 30, "frictionUsd": 10, "oppCostAprPct": 5},
        {"mode": "tvl", "fdvBear": 10e6, "fdvBase": 20e6, "fdvBull": 30e6, "communitySharePct": 105, "totalPoolTvl": 100000, "userCapital": 1000, "durationDays": 30, "frictionUsd": 10, "oppCostAprPct": 5},
        {"mode": "tvl", "fdvBear": 1e12, "fdvBase": 5e12, "fdvBull": 1e13, "communitySharePct": 2.5, "totalPoolTvl": 5e10, "userCapital": 1e7, "durationDays": 365, "frictionUsd": 500, "oppCostAprPct": 6},
    ]
    for _ in range(random_per_module):
        mode = rng.choice(["tvl", "points"])
        pool = round(10 ** rng.uniform(3, 10), 2)
        u_cap = round(pool * rng.uniform(0, 0.5), 2) if mode == "tvl" else round(10 ** rng.uniform(2, 7), 2)
        u_pts = round(pool * rng.uniform(0, 0.5), 2) if mode == "points" else 0
        f_bear = round(10 ** rng.uniform(5, 11), 2)
        f_base = round(f_bear * rng.uniform(1.0, 5.0), 2)
        f_bull = round(f_base * rng.uniform(1.0, 5.0), 2)
        airdrop_cases.append({
            "mode": mode,
            "fdvBear": f_bear,
            "fdvBase": f_base,
            "fdvBull": f_bull,
            "communitySharePct": round(rng.uniform(0, 40), 4),
            "totalPoolTvl": pool,
            "userCapital": u_cap,
            "totalPoints": pool,
            "userPoints": u_pts,
            "durationDays": rng.randint(1, 730),
            "frictionUsd": round(rng.uniform(0, 2000), 2),
            "oppCostAprPct": round(rng.uniform(0, 25), 3),
        })
    for c in airdrop_cases:
        vectors.append(("airdrop", c))

    # 2. Canonical + boundary vectors for Module 2 (dilution)
    dilution_cases = [
        {"currentPoolTvl": 2e6, "organicBaseAprPct": 3.5, "dailyIncentiveBudgetUsd": 1500, "userDepositUsd": 250000, "holdingDays": 30, "frictionPct": 0.4},
        {"currentPoolTvl": 0, "organicBaseAprPct": 4, "dailyIncentiveBudgetUsd": 1000, "userDepositUsd": 50000, "holdingDays": 7, "frictionPct": 0.2},
        {"currentPoolTvl": 1e6, "organicBaseAprPct": 0, "dailyIncentiveBudgetUsd": 0, "userDepositUsd": 10000, "holdingDays": 90, "frictionPct": 0.5},
        {"currentPoolTvl": 1e6, "organicBaseAprPct": 0, "dailyIncentiveBudgetUsd": 0, "userDepositUsd": 10000, "holdingDays": 90, "frictionPct": 0},
        {"currentPoolTvl": 1e6, "organicBaseAprPct": 5, "dailyIncentiveBudgetUsd": 100, "userDepositUsd": 0, "holdingDays": 30, "frictionPct": 0.1},
        {"currentPoolTvl": -100, "organicBaseAprPct": 5, "dailyIncentiveBudgetUsd": 100, "userDepositUsd": 1000, "holdingDays": 30, "frictionPct": 0.1},
        {"currentPoolTvl": 1e6, "organicBaseAprPct": 5, "dailyIncentiveBudgetUsd": 100, "userDepositUsd": 1000, "holdingDays": 0, "frictionPct": 0.1},
        {"currentPoolTvl": 1e6, "organicBaseAprPct": 5, "dailyIncentiveBudgetUsd": 100, "userDepositUsd": 1000, "holdingDays": 30, "frictionPct": 105},
        {"currentPoolTvl": 5e9, "organicBaseAprPct": 2.25, "dailyIncentiveBudgetUsd": 250000, "userDepositUsd": 2e8, "holdingDays": 365, "frictionPct": 0.15},
    ]
    for _ in range(random_per_module):
        dilution_cases.append({
            "currentPoolTvl": round(10 ** rng.uniform(3, 10), 2),
            "organicBaseAprPct": round(rng.uniform(0, 30), 3),
            "dailyIncentiveBudgetUsd": round(10 ** rng.uniform(0, 6), 2),
            "userDepositUsd": round(10 ** rng.uniform(2, 8), 2),
            "holdingDays": rng.choice([7, 30, 90, rng.randint(1, 730)]),
            "frictionPct": round(rng.uniform(0, 5), 4),
        })
    for c in dilution_cases:
        vectors.append(("dilution", c))

    # 3. Canonical + boundary vectors for Module 3 (unlock)
    unlock_cases = [
        {"circulatingSupply": 2e8, "totalSupply": 1e9, "referencePriceUsd": 1.5, "periodDays": 90, "unlockTokens": 3e7, "buybackBudgetUsd": 12e6},
        {"circulatingSupply": 0, "totalSupply": 1e9, "referencePriceUsd": 1.5, "periodDays": 90, "unlockTokens": 3e7, "buybackBudgetUsd": 12e6},
        {"circulatingSupply": 2e9, "totalSupply": 1e9, "referencePriceUsd": 1.5, "periodDays": 90, "unlockTokens": 3e7, "buybackBudgetUsd": 12e6},
        {"circulatingSupply": 5e8, "totalSupply": 1e9, "referencePriceUsd": 0, "periodDays": 30, "unlockTokens": 1e7, "buybackBudgetUsd": 5e6},
        {"circulatingSupply": 5e8, "totalSupply": 1e9, "referencePriceUsd": 2.0, "periodDays": 365, "unlockTokens": 0, "buybackBudgetUsd": 5e6},
        {"circulatingSupply": 9e8, "totalSupply": 1e9, "referencePriceUsd": 0.5, "periodDays": 30, "unlockTokens": 2e8, "buybackBudgetUsd": 1e6},
        {"circulatingSupply": 1e8, "totalSupply": 1e9, "referencePriceUsd": 1.0, "periodDays": 0, "unlockTokens": 1e7, "buybackBudgetUsd": 1e6},
        {"circulatingSupply": 1e11, "totalSupply": 1e12, "referencePriceUsd": 0.0025, "periodDays": 365, "unlockTokens": 5e10, "buybackBudgetUsd": 7.5e7},
    ]
    for _ in range(random_per_module):
        total = round(10 ** rng.uniform(5, 12), 2)
        circ = round(total * rng.uniform(0.01, 1.0), 2)
        unlock_tok = round(total * rng.uniform(0, 0.4), 2)
        unlock_cases.append({
            "circulatingSupply": circ,
            "totalSupply": total,
            "referencePriceUsd": round(10 ** rng.uniform(-4, 3), 6),
            "periodDays": rng.choice([30, 90, 365, rng.randint(1, 730)]),
            "unlockTokens": unlock_tok,
            "buybackBudgetUsd": round(10 ** rng.uniform(0, 9), 2),
        })
    for c in unlock_cases:
        vectors.append(("unlock", c))

    return vectors


def run_parity_verification(seed=20261216, random_per_module=150):
    vectors = _build_vectors(seed=seed, random_per_module=random_per_module)
    node_script = """
import fs from 'node:fs';
import { calcAirdropEV, calcIncentiveDilution, calcUnlockBuyback } from './src/js/decision_lab.js';
const vectors = JSON.parse(fs.readFileSync(0, 'utf8'));
const out = vectors.map(([mod, inp]) => {
  if (mod === 'airdrop') return calcAirdropEV(inp);
  if (mod === 'dilution') return calcIncentiveDilution(inp);
  return calcUnlockBuyback(inp);
});
process.stdout.write(JSON.stringify(out));
"""
    proc = subprocess.run(
        ["node", "--input-type=module", "-e", node_script],
        input=json.dumps(vectors),
        text=True,
        capture_output=True,
        cwd=str(ROOT),
        check=True,
    )
    js_results = json.loads(proc.stdout)
    assert len(js_results) == len(vectors)

    counts = {"airdrop": 0, "dilution": 0, "unlock": 0, "invalid": 0}
    for idx, ((mod, inp), js_res) in enumerate(zip(vectors, js_results)):
        if mod == "airdrop":
            py_res = calc_airdrop_ev_decimal(inp)
        elif mod == "dilution":
            py_res = calc_incentive_dilution_decimal(inp)
        else:
            py_res = calc_unlock_buyback_decimal(inp)

        _assert_parity(py_res, js_res, path=f"case[{idx}]({mod})")
        counts[mod] += 1
        if not py_res["valid"]:
            counts["invalid"] += 1

    return {
        "precisionDigits": decimal.getcontext().prec,
        "seed": seed,
        "totalCases": len(vectors),
        "byModule": counts,
        "status": "PASS",
    }


def main():
    parser = argparse.ArgumentParser(description="Verify 60-digit Decimal parity with EarnErer V4 JS Decision Lab engines.")
    parser.add_argument("--seed", type=int, default=20261216)
    parser.add_argument("--random-per-module", type=int, default=150)
    args = parser.parse_args()
    summary = run_parity_verification(seed=args.seed, random_per_module=args.random_per_module)
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
