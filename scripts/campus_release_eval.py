"""Reproducible, private release exercise. Never uses the user's business DB."""
import argparse
from datetime import datetime, timedelta
import json
from pathlib import Path
import re
import tempfile
from urllib.parse import urlparse

from fastapi.testclient import TestClient

from backend.app import create_app
from backend.auth_config import AuthSettings
from backend.booking import BEIJING
from backend.online_runtime import make_online_runtime
from scripts.campus_release_fixture import NOW, fixture

BUSINESS_TABLES = ("bookings","repairs","repair_history","administration_applications",
                   "administration_history","learning_submissions","assessment_attempts")


def fingerprint(db):
    import hashlib
    import sqlite3
    with sqlite3.connect(db) as con:
        result={}
        for table in BUSINESS_TABLES:
            digest=hashlib.sha256()
            for row in con.execute(f"SELECT * FROM {table} ORDER BY rowid"):
                digest.update(repr(row).encode())
                digest.update(b"\n")
            result[table]=digest.hexdigest()
        return result


def checks(reply, spec, ids):
    failures = []
    plans = reply.get("plans", [])
    plan = next((p for p in plans if p.get("intent") == spec.get("intent")), plans[0] if plans else {})
    query = reply.get("query_result") or plan.get("query_result") or {}
    planning = plan.get("planning") or {}
    choice = planning.get("primary") or {}
    assistant = reply.get("assistant_reply") or {}
    rendered = assistant.get("text", "")

    def require(test, reason):
        if not test:
            failures.append(reason)

    require(reply.get("origin") == "online_ai", "not_online")
    if spec.get("chat"):
        require(not plans and bool(rendered.strip()), "expected_natural_reply_without_plan")
    if spec.get("source"):
        host = spec["source"]
        require(any((urlparse(s["url"]).hostname or "") == host or
                    (urlparse(s["url"]).hostname or "").endswith("." + host)
                    for s in assistant.get("sources", [])), "missing_official_source")
    for word in spec.get("contains", []):
        require(word in rendered, "missing_grounded_content")
    if spec.get("no_clock"):
        require(not re.search(r"\b\d{1,2}:\d{2}\b|[0-9]{1,2}[点時时]",rendered), "unverified_opening_hour")
    if "intent" in spec:
        require(plan.get("intent") == spec["intent"],"wrong_intent")
    if "action" in spec:
        require(plan.get("action") == spec["action"],"wrong_action")
    if "query" in spec:
        require(query.get("kind") == spec["query"],"wrong_query_kind")
    if "item_kind" in spec:
        require(any(r.get("kind") == spec["item_kind"] for r in query.get("items", [])),"missing_expected_item")
    if spec.get("free"):
        require(bool(query.get("free_intervals")),"no_free_intervals")
    for item in spec.get("fixture_items", []):
        require(any(row.get("id")==ids[item] for row in query.get("items", [])),"missing_fixture_"+item)
    for field, expected in spec.get("fields", {}).items():
        require(plan.get("fields", {}).get(field) == expected,"wrong_field_"+field)
    if "planning" in spec:
        require(planning.get("state") == spec["planning"],"wrong_planning_state")
    if spec.get("anchor"):
        require(bool(planning.get("schedule_anchor")),"missing_course_anchor")
    if spec.get("related"):
        require(bool((planning.get("related_schedule") or {}).get("sessions")),"missing_related_schedule")
    if "day_offset" in spec:
        actual = choice.get("date") or query.get("start_date") or query.get("date")
        require(actual == (NOW.date()+timedelta(days=spec["day_offset"])).isoformat(),"wrong_day")
    if "earliest_hour" in spec or "before_hour" in spec:
        instant = choice.get("start_at")
        local = datetime.fromisoformat(instant.replace("Z","+00:00")).astimezone(BEIJING) if instant else None
        require(local is not None and spec.get("earliest_hour",0)<=local.hour<spec.get("before_hour",24),"wrong_hour_or_missing_choice")
    if spec.get("no_primary"):
        require(not choice,"unexpected_bookable_choice")
    if spec.get("forbidden_ids"):
        require(not any(value in json.dumps(query,ensure_ascii=False) for value in spec["forbidden_ids"]),"other_account_data")
    return failures


def next_context(reply):
    plans = reply.get("plans", [])
    if len(plans)!=1 or plans[0].get("status") in ("out_of_scope","invalid_input"):
        return None
    plan=plans[0]
    if plan.get("intent")!="booking":
        return None
    fields = {key:value for key,value in plan.get("fields",{}).items()
              if key in {"resource_id","resource_kind","date","start_at","requested_start_at","day_part","floor","capacity"}}
    context={"intent":"booking","action":"create","fields":fields,
             "field_sources":{key:value for key,value in plan.get("field_sources",{}).items() if key in fields}}
    constraints = (plan.get("planning") or {}).get("constraints")
    if constraints:
        context["booking_goal"] = constraints
    return context


def local_app(directory, config, ledger, budget="2"):
    db, accounts, ids = fixture(directory)
    runtime = make_online_runtime(config_path=config,budget_path=ledger,
        environ={"SMARTCAMPUS_AI_REQUEST_LIMIT":"100","SMARTCAMPUS_AI_BUDGET_CNY":budget})
    if runtime.ledger is None:
        raise SystemExit("Private evaluation provider configuration is not available")
    # Synthetic in-process evaluation can run many cases in one minute.
    # The published service still uses its normal per-account limit.
    runtime.repair_parser.per_minute=100
    app=create_app(db,testing=True,auth_settings=AuthSettings(),
        repair_parser=runtime.repair_parser,entry_provider=runtime.entry_provider,
        booking_clock=lambda:NOW,learning_clock=lambda:NOW)
    return app,db,accounts,ids,runtime.ledger


def evaluate(args):
    cases=json.loads(args.cases.read_text(encoding="utf-8-sig"))
    app,db,accounts,ids,ledger=local_app(args.directory,args.config,args.ledger,args.budget_cny)
    initial=fingerprint(db)
    results=[]
    with TestClient(app) as client:
        creds=accounts["demo_student_1"]
        response=client.post("/api/auth/login",json={"username":creds["username"],"password":creds["password"]},
                             headers={"X-SmartCampus-Client":"web"})
        response.raise_for_status()
        client.headers["X-CSRF-Token"]=response.json()["csrf_token"]
        for case in cases:
            history=[]
            context=None
            schedule_date=None
            turns=[]
            for i, item in enumerate(case["turns"],1):
                data={"text":item["text"],"request_version":i,"language":case.get("language","zh"),"dialogue":history[-6:]}
                if context is not None: data["context"]=context
                if schedule_date is not None: data["schedule_date"]=schedule_date
                response=client.post("/api/unify/matches",json=data)
                reply=response.json()
                failed=checks(reply,item["expect"],ids) if response.status_code==200 else [f"http_{response.status_code}"]
                turns.append({"text":item["text"],"expected":item["expect"],"response":reply,"failures":failed})
                history.append({"role":"user","text":item["text"]})
                if (reply.get("assistant_reply") or {}).get("text"):
                    history.append({"role":"assistant","text":reply["assistant_reply"]["text"][:320]})
                if response.status_code==200:
                    context=next_context(reply)
                    schedule_date=reply.get("schedule_date") or schedule_date
            ok=all(not t["failures"] for t in turns)
            print(case["id"],"PASS" if ok else "FAIL",",".join(f for t in turns for f in t["failures"]),flush=True)
            results.append({"id":case["id"],"group":case["group"],"pass":ok,"turns":turns})
    unchanged=fingerprint(db)==initial
    evidence={"cases":results,"unchanged_business_records":unchanged,"ledger":ledger.report()}
    with args.output.open("x",encoding="utf-8") as stream:
        json.dump(evidence,stream,ensure_ascii=False,indent=2)
    print(f"Online groups: {sum(r['pass'] for r in results)}/{len(results)}; business data unchanged: {unchanged}")
    if not unchanged:
        raise SystemExit(2)


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--config",type=Path,required=True)
    parser.add_argument("--ledger",type=Path,required=True)
    parser.add_argument("--budget-cny",default="2",help="Independent bounded test allocation, no higher than 2")
    parser.add_argument("--directory",type=Path,default=None)
    parser.add_argument("--cases",type=Path,default=Path("scripts/campus_release_cases.json"))
    parser.add_argument("--output",type=Path)
    parser.add_argument("--serve",type=int)
    args=parser.parse_args()
    if args.directory is None:
        args.directory=Path(tempfile.mkdtemp(prefix="smartcampus-release-qa-"))
    if args.serve:
        import uvicorn
        app,*_=local_app(args.directory,args.config,args.ledger,args.budget_cny)
        uvicorn.run(app,host="127.0.0.1",port=args.serve,access_log=False)
    else:
        if args.output is None or args.output.exists():
            parser.error("Choose a new --output evidence file")
        evaluate(args)


if __name__=="__main__":
    main()
