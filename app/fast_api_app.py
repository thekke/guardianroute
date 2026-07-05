# Copyright 2026 Google LLC
#
# Licensed under the Apache License, Version 2.0 (the "License");
# you may not use this file except in compliance with the License.
# You may obtain a copy of the License at
#
#     https://www.apache.org/licenses/LICENSE-2.0
#
# Unless required by applicable law or agreed to in writing, software
# distributed under the License is distributed on an "AS IS" BASIS,
# WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
# See the License for the specific language governing permissions and
# limitations under the License.
import os

import google.auth
from fastapi import FastAPI
from google.adk.cli.fast_api import get_fast_api_app
from google.cloud import logging as google_cloud_logging

from app.app_utils.telemetry import setup_telemetry
from app.app_utils.typing import Feedback

setup_telemetry()
_, project_id = google.auth.default()
logging_client = google_cloud_logging.Client()
logger = logging_client.logger(__name__)
allow_origins = (
    os.getenv("ALLOW_ORIGINS", "").split(",") if os.getenv("ALLOW_ORIGINS") else None
)

# Artifact bucket for ADK (created by Terraform, passed via env var)
logs_bucket_name = os.environ.get("LOGS_BUCKET_NAME")

AGENT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
# In-memory session configuration - no persistent storage
session_service_uri = None

artifact_service_uri = f"gs://{logs_bucket_name}" if logs_bucket_name else None

app: FastAPI = get_fast_api_app(
    agents_dir=AGENT_DIR,
    web=True,
    artifact_service_uri=artifact_service_uri,
    allow_origins=allow_origins,
    session_service_uri=session_service_uri,
    otel_to_cloud=True,
)
app.title = "guardianroute"
app.description = "API for interacting with the Agent guardianroute"


# Override default root redirect
app.router.routes = [r for r in app.router.routes if getattr(r, "path", None) != "/"]

# Mount custom static console files
from fastapi.staticfiles import StaticFiles
from fastapi.responses import RedirectResponse, HTMLResponse
from fastapi import Request, HTTPException
from pydantic import BaseModel
from typing import Optional, List
import httpx

static_dir = os.path.join(os.path.dirname(os.path.abspath(__file__)), "static")
os.makedirs(static_dir, exist_ok=True)
app.mount("/console", StaticFiles(directory=static_dir, html=True), name="console")

@app.get("/")
async def redirect_root():
    return RedirectResponse(url="/console/")

# Pydantic Schemas for Custom API
class TriggerRequest(BaseModel):
    description: str

class ResumeRequest(BaseModel):
    decision: str
    units: Optional[List[str]] = None

class ResourceStatusRequest(BaseModel):
    unit: str
    status: str

class ResolveRequest(BaseModel):
    incident_id: str

class AutoDispatchConfigRequest(BaseModel):
    enabled: bool

def get_internal_url(request: Request) -> str:
    port = os.getenv("PORT")
    if port:
        return f"http://127.0.0.1:{port}"
    if request.url.port:
        return f"http://127.0.0.1:{request.url.port}"
    return "http://127.0.0.1:8000"

@app.get("/api/incidents")
async def get_incidents(request: Request):
    base_url = get_internal_url(request)
    async with httpx.AsyncClient() as client:
        # Check if session exists, create if not
        resp = await client.get(f"{base_url}/apps/app/users/dispatcher/sessions/dispatcher_session")
        if resp.status_code == 404:
            create_payload = {
                "session_id": "dispatcher_session",
                "state": {
                    "auto_dispatch": False,
                    "resource_status": {
                        "Ambulance A": {"status": "Available", "origin": "Local", "eta": 0},
                        "Ambulance B": {"status": "Available", "origin": "Local", "eta": 0},
                        "Fire Engine 1": {"status": "Available", "origin": "Local", "eta": 0},
                        "Fire Engine 2": {"status": "Available", "origin": "Local", "eta": 0},
                        "Police Cruiser 1": {"status": "Available", "origin": "Local", "eta": 0},
                        "Police Cruiser 2": {"status": "Available", "origin": "Local", "eta": 0},
                        "Rescue Squad 1": {"status": "Available", "origin": "Local", "eta": 0}
                    },
                    "incidents": []
                }
            }
            await client.post(f"{base_url}/apps/app/users/dispatcher/sessions", json=create_payload)
            resp = await client.get(f"{base_url}/apps/app/users/dispatcher/sessions/dispatcher_session")
        
        session_data = resp.json()
        state = session_data.get("state", {})
        return state.get("incidents", [])

@app.get("/api/resources")
async def get_resources(request: Request):
    base_url = get_internal_url(request)
    async with httpx.AsyncClient() as client:
        resp = await client.get(f"{base_url}/apps/app/users/dispatcher/sessions/dispatcher_session")
        if resp.status_code == 404:
            create_payload = {
                "session_id": "dispatcher_session",
                "state": {
                    "auto_dispatch": False,
                    "resource_status": {
                        "Ambulance A": {"status": "Available", "origin": "Local", "eta": 0},
                        "Ambulance B": {"status": "Available", "origin": "Local", "eta": 0},
                        "Fire Engine 1": {"status": "Available", "origin": "Local", "eta": 0},
                        "Fire Engine 2": {"status": "Available", "origin": "Local", "eta": 0},
                        "Police Cruiser 1": {"status": "Available", "origin": "Local", "eta": 0},
                        "Police Cruiser 2": {"status": "Available", "origin": "Local", "eta": 0},
                        "Rescue Squad 1": {"status": "Available", "origin": "Local", "eta": 0}
                    },
                    "incidents": []
                }
            }
            await client.post(f"{base_url}/apps/app/users/dispatcher/sessions", json=create_payload)
            resp = await client.get(f"{base_url}/apps/app/users/dispatcher/sessions/dispatcher_session")

        
        session_data = resp.json()
        state = session_data.get("state", {})
        return state.get("resource_status", {})

@app.post("/api/trigger")
async def trigger_incident(req: TriggerRequest, request: Request):
    base_url = get_internal_url(request)
    async with httpx.AsyncClient() as client:
        # Ensure session exists
        await get_incidents(request)
        
        # Trigger run
        run_payload = {
            "app_name": "app",
            "user_id": "dispatcher",
            "session_id": "dispatcher_session",
            "new_message": {
                "role": "user",
                "parts": [{"text": req.description}]
            }
        }
        await client.post(f"{base_url}/run", json=run_payload, timeout=60.0)
        
        # Get latest state
        resp = await client.get(f"{base_url}/apps/app/users/dispatcher/sessions/dispatcher_session")
        return resp.json().get("state", {})

@app.post("/api/resume")
async def resume_incident(req: ResumeRequest, request: Request):
    base_url = get_internal_url(request)
    async with httpx.AsyncClient() as client:
        # Resume run using function response structure matching dispatcher_review interrupt
        resume_payload = {
            "app_name": "app",
            "user_id": "dispatcher",
            "session_id": "dispatcher_session",
            "new_message": {
                "role": "user",
                "parts": [{
                    "function_response": {
                        "id": "dispatch_approval",
                        "name": "dispatch_approval",
                        "response": {
                            "decision": req.decision,
                            "units": req.units or []
                        }
                    }
                }]
            }
        }
        await client.post(f"{base_url}/run", json=resume_payload, timeout=60.0)
        
        # Get latest state
        resp = await client.get(f"{base_url}/apps/app/users/dispatcher/sessions/dispatcher_session")
        return resp.json().get("state", {})

@app.post("/api/resource/status")
async def update_resource_status(req: ResourceStatusRequest, request: Request):
    base_url = get_internal_url(request)
    async with httpx.AsyncClient() as client:
        resp = await client.get(f"{base_url}/apps/app/users/dispatcher/sessions/dispatcher_session")
        if resp.status_code == 404:
            raise HTTPException(status_code=404, detail="Session not found")
        
        session_data = resp.json()
        state = session_data.get("state", {})
        resource_status = state.get("resource_status", {}).copy()
        if req.unit in resource_status:
            resource_status[req.unit]["status"] = req.status
            if req.status == "Available":
                resource_status[req.unit]["eta"] = 0
        
        patch_payload = {
            "state_delta": {
                "resource_status": resource_status
            }
        }
        await client.patch(
            f"{base_url}/apps/app/users/dispatcher/sessions/dispatcher_session",
            json=patch_payload
        )
        return {"status": "success", "resource_status": resource_status}

@app.post("/api/resolve")
async def resolve_incident(req: ResolveRequest, request: Request):
    base_url = get_internal_url(request)
    async with httpx.AsyncClient() as client:
        resp = await client.get(f"{base_url}/apps/app/users/dispatcher/sessions/dispatcher_session")
        if resp.status_code == 404:
            raise HTTPException(status_code=404, detail="Session not found")
        
        session_data = resp.json()
        state = session_data.get("state", {})
        incidents = state.get("incidents", []).copy()
        resource_status = state.get("resource_status", {}).copy()
        
        print(f"[RESOLVE DEBUG] Resolving incident: {req.incident_id}")
        print(f"[RESOLVE DEBUG] Current resource status keys: {list(resource_status.keys())}")
        
        incident = next((inc for inc in incidents if inc["id"] == req.incident_id), None)
        if incident:
            incident["status"] = "Resolved"
            incident["release_time_left"] = 0
            # Free up all dispatched units
            for u in incident.get("dispatched_units", []):
                if u in resource_status and resource_status[u] is not None:
                    if resource_status[u].get("origin") == "Borrowed":
                        print(f"[RESOLVE DEBUG] Setting dispatched borrowed unit to None: {u}")
                        resource_status[u] = None
                    else:
                        resource_status[u]["status"] = "Available"
                        resource_status[u]["eta"] = 0

        # Clean up any borrowed resources that are not active in any incident (dispatched or recommended)
        active_borrowed_needed = set()
        for inc in incidents:
            print(f"[RESOLVE DEBUG] Checking incident {inc['id']} status: {inc.get('status')}")
            if inc.get("status") in ("Active", "Triage", "Triaged", "Dispatched", "Overridden"):
                print(f"[RESOLVE DEBUG] Incident {inc['id']} is active/triage. Dispatched: {inc.get('dispatched_units')}, Recommended: {inc.get('recommended_units')}")
                for u in inc.get("dispatched_units", []):
                    active_borrowed_needed.add(u)
                    # Normalize name (strip Borrowed suffix just in case)
                    active_borrowed_needed.add(u.replace(" (Borrowed)", ""))
                for u in inc.get("recommended_units", []):
                    active_borrowed_needed.add(u)
                    # Normalize name
                    active_borrowed_needed.add(u.replace(" (Borrowed)", ""))

        print(f"[RESOLVE DEBUG] Active borrowed needed set: {active_borrowed_needed}")

        for u in list(resource_status.keys()):
            if resource_status[u] is None:
                continue
            is_borrowed = resource_status[u].get("origin") == "Borrowed"
            # Normalize key name for set lookup
            normalized_u = u.replace(" (Borrowed)", "")
            not_needed = (u not in active_borrowed_needed) and (normalized_u not in active_borrowed_needed)
            print(f"[RESOLVE DEBUG] Checking resource '{u}': is_borrowed={is_borrowed}, not_needed={not_needed}")
            if is_borrowed and not_needed:
                print(f"[RESOLVE DEBUG] Setting borrowed resource to None: {u}")
                resource_status[u] = None

        patch_payload = {
            "state_delta": {
                "incidents": incidents,
                "resource_status": resource_status
            }
        }
        await client.patch(
            f"{base_url}/apps/app/users/dispatcher/sessions/dispatcher_session",
            json=patch_payload
        )
        
        clean_resources = {k: v for k, v in resource_status.items() if v is not None}
        return {"status": "success", "incidents": incidents, "resource_status": clean_resources}

@app.post("/api/config/autodispatch")
async def update_autodispatch_config(req: AutoDispatchConfigRequest, request: Request):
    base_url = get_internal_url(request)
    async with httpx.AsyncClient() as client:
        await get_incidents(request)
        patch_payload = {
            "state_delta": {
                "auto_dispatch": req.enabled
            }
        }
        await client.patch(
            f"{base_url}/apps/app/users/dispatcher/sessions/dispatcher_session",
            json=patch_payload
        )
        return {"status": "success", "auto_dispatch": req.enabled}

@app.get("/api/config/autodispatch")
async def get_autodispatch_config(request: Request):
    base_url = get_internal_url(request)
    async with httpx.AsyncClient() as client:
        resp = await client.get(f"{base_url}/apps/app/users/dispatcher/sessions/dispatcher_session")
        if resp.status_code == 404:
            return {"auto_dispatch": False}
        state = resp.json().get("state", {})
        return {"auto_dispatch": state.get("auto_dispatch", False)}

@app.post("/api/reset")
async def reset_session(request: Request):
    base_url = get_internal_url(request)
    async with httpx.AsyncClient() as client:
        await client.delete(f"{base_url}/apps/app/users/dispatcher/sessions/dispatcher_session")
        # Re-create session
        create_payload = {
            "session_id": "dispatcher_session",
            "state": {
                "auto_dispatch": False,
                "resource_status": {
                    "Ambulance A": {"status": "Available", "origin": "Local", "eta": 0},
                    "Ambulance B": {"status": "Available", "origin": "Local", "eta": 0},
                    "Fire Engine 1": {"status": "Available", "origin": "Local", "eta": 0},
                    "Fire Engine 2": {"status": "Available", "origin": "Local", "eta": 0},
                    "Police Cruiser 1": {"status": "Available", "origin": "Local", "eta": 0},
                    "Police Cruiser 2": {"status": "Available", "origin": "Local", "eta": 0},
                    "Rescue Squad 1": {"status": "Available", "origin": "Local", "eta": 0}
                },
                "incidents": []
            }
        }
        await client.post(f"{base_url}/apps/app/users/dispatcher/sessions", json=create_payload)
        return {"status": "reset"}


@app.post("/feedback")
def collect_feedback(feedback: Feedback) -> dict[str, str]:
    """Collect and log feedback.

    Args:
        feedback: The feedback data to log

    Returns:
        Success message
    """
    logger.log_struct(feedback.model_dump(), severity="INFO")
    return {"status": "success"}


# Main execution
if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="0.0.0.0", port=8000)

