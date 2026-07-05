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

import datetime
import json
import logging
import os
from typing import Any
from pydantic import BaseModel, Field

import google.auth
from google.adk.agents.context import Context
from google.adk.apps import App, ResumabilityConfig
from google.adk.events.event import Event
from google.adk.events.request_input import RequestInput
from google.adk.workflow import START, Edge, FunctionNode, Workflow
from google.genai import Client, types

# Configure logger
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

# Initialize GCP Environment for Vertex AI
try:
    _, project_id = google.auth.default()
    os.environ["GOOGLE_CLOUD_PROJECT"] = project_id
    os.environ["GOOGLE_GENAI_USE_VERTEXAI"] = "True"
except Exception as e:
    logger.warning(
        f"Could not load default GCP credentials: {e}. Falling back to Gemini Developer API."
    )
    os.environ["GOOGLE_CLOUD_PROJECT"] = "test-project"
    os.environ["GOOGLE_GENAI_USE_VERTEXAI"] = "False"

os.environ["GOOGLE_CLOUD_LOCATION"] = "global"

# ==========================================================
# Pydantic State Schemas
# ==========================================================

class DispatchState(BaseModel):
    incidents: list[dict] = []
    active_incident_id: str | None = None
    triage_result: dict | None = None
    resource_status: dict = {}
    playbook: str | None = None
    status: str | None = None
    auto_dispatch: bool = True

# ==========================================================
# Helper to Call Gemini Client
# ==========================================================

def call_gemini(system_instruction: str, prompt: str) -> str:
    """Helper to query the Gemini-2.5-Flash model."""
    client = Client()
    try:
        response = client.models.generate_content(
            model="gemini-2.5-flash",
            contents=prompt,
            config=types.GenerateContentConfig(
                system_instruction=system_instruction,
                temperature=0.2,
            )
        )
        return response.text.strip()
    except Exception as e:
        logger.error(f"Error calling Gemini: {e}")
        return "{}"

# ==========================================================
# Graph Nodes
# ==========================================================

def parse_incident(ctx: Context, node_input: Any):
    """Ingests the user's emergency incident report."""
    # Ensure resource status is initialized
    if not ctx.state.get("resource_status"):
        ctx.state["resource_status"] = {
            "Ambulance A": {"status": "Available", "origin": "Local", "eta": 0},
            "Ambulance B": {"status": "Available", "origin": "Local", "eta": 0},
            "Fire Engine 1": {"status": "Available", "origin": "Local", "eta": 0},
            "Fire Engine 2": {"status": "Available", "origin": "Local", "eta": 0},
            "Police Cruiser 1": {"status": "Available", "origin": "Local", "eta": 0},
            "Police Cruiser 2": {"status": "Available", "origin": "Local", "eta": 0},
            "Rescue Squad 1": {"status": "Available", "origin": "Local", "eta": 0}
        }
        
    text_data = ""
    if hasattr(node_input, "parts") and node_input.parts:
        text_data = node_input.parts[0].text or ""
    elif isinstance(node_input, str):
        text_data = node_input
    else:
        text_data = str(node_input)
        
    text_data = text_data.strip()
    
    # If the parser gets a resume decision directly (bypassing normal flow)
    if text_data.startswith("APPROVE_DISPATCH:") or text_data.startswith("OVERRIDE_DISPATCH:"):
        yield Event(output=text_data)
        return

    # Check for start command
    if text_data.lower() in ("/start", "start"):
        msg = "🚨 **GuardianRoute Emergency Dispatch Console is Active**.\n\nReady to receive emergency reports. Type a description of the incident to initiate triage."
        yield Event(content=types.Content(role="model", parts=[types.Part.from_text(text=msg)]))
        yield Event(output="READY")
        return
        
    incidents = ctx.state.get("incidents", [])
    inc_id = f"INC-{len(incidents) + 1:03d}"
    
    import random
    lat = random.uniform(-33.892, -33.885)
    lng = random.uniform(151.178, 151.188)
    
    new_inc = {
        "id": inc_id,
        "time": datetime.datetime.now().strftime("%H:%M:%S"),
        "description": text_data,
        "severity": "Unknown",
        "category": "Unknown",
        "status": "Triage",
        "recommended_units": [],
        "dispatched_units": [],
        "playbook": None,
        "latitude": lat,
        "longitude": lng,
        "release_time_left": 0
    }
    
    incidents.append(new_inc)
    
    yield Event(
        state={
            "incidents": incidents,
            "active_incident_id": inc_id,
            "status": "Triaged"
        }
    )
    yield Event(output=new_inc)


def triage_incident(ctx: Context, node_input: Any):
    """Triages the emergency report and recommends resource units."""
    if isinstance(node_input, str) and (node_input == "READY" or node_input.startswith("APPROVE_DISPATCH:") or node_input.startswith("OVERRIDE_DISPATCH:")):
        yield Event(output=node_input)
        return

    inc_id = ctx.state.get("active_incident_id")
    if not inc_id:
        yield Event(output="ERROR")
        return
        
    incidents = ctx.state.get("incidents", [])
    incident = next((inc for inc in incidents if inc["id"] == inc_id), None)
    if not incident:
        yield Event(output="ERROR")
        return

    # Check currently available resources
    resources = ctx.state.get("resource_status", {})
    
    # Check if local units of specific types are saturated, and borrow from adjacent areas accordingly
    local_ambulances = [k for k in resources if "Ambulance" in k and resources[k].get("origin") == "Local"]
    available_local_ambulances = [k for k in local_ambulances if resources[k].get("status") == "Available"]
    if len(available_local_ambulances) == 0:
        if "Ambulance C (Borrowed)" not in resources:
            resources["Ambulance C (Borrowed)"] = {"status": "Available", "origin": "Borrowed", "eta": 0}
            
    local_fire = [k for k in resources if "Fire Engine" in k and resources[k].get("origin") == "Local"]
    available_local_fire = [k for k in local_fire if resources[k].get("status") == "Available"]
    if len(available_local_fire) == 0:
        if "Fire Engine 3 (Borrowed)" not in resources:
            resources["Fire Engine 3 (Borrowed)"] = {"status": "Available", "origin": "Borrowed", "eta": 0}
            
    local_police = [k for k in resources if "Police Cruiser" in k and resources[k].get("origin") == "Local"]
    available_local_police = [k for k in local_police if resources[k].get("status") == "Available"]
    if len(available_local_police) == 0:
        if "Police Cruiser 3 (Borrowed)" not in resources:
            resources["Police Cruiser 3 (Borrowed)"] = {"status": "Available", "origin": "Borrowed", "eta": 0}
            
    local_rescue = [k for k in resources if "Rescue Squad" in k and resources[k].get("origin") == "Local"]
    available_local_rescue = [k for k in local_rescue if resources[k].get("status") == "Available"]
    if len(available_local_rescue) == 0:
        if "Rescue Squad 2 (Borrowed)" not in resources:
            resources["Rescue Squad 2 (Borrowed)"] = {"status": "Available", "origin": "Borrowed", "eta": 0}
                
    # Now build the full list of available units
    available_units = [k for k, v in resources.items() if v.get("status") == "Available"]

    prompt = (
        f"You are a Crisis Dispatch Triage Specialist.\n\n"
        f"Emergency Call Description: \"{incident['description']}\"\n\n"
        f"Available Emergency Units: {', '.join(available_units)}\n\n"
        f"Your task is to classify this emergency. Determine the severity (Low, Medium, High, Critical), "
        f"the category (Medical, Fire, Traffic, Police, Rescue), and recommend which available units should be dispatched.\n\n"
        f"Strict Dispatch Constraints:\n"
        f"- If the category is 'Fire', you MUST recommend at least one 'Fire Engine' from the available list.\n"
        f"- If the category is 'Medical', you MUST recommend at least one 'Ambulance' from the available list.\n"
        f"- If the category is 'Police' or 'Traffic', you MUST recommend at least one 'Police Cruiser' from the available list.\n"
        f"- If the category is 'Rescue', you MUST recommend at least one 'Rescue Squad' or 'Fire Engine' from the available list.\n\n"
        f"Return your analysis in JSON format EXACTLY as shown below, with no markdown code blocks:\n"
        f"{{\n"
        f"  \"severity\": \"Low\" or \"Medium\" or \"High\" or \"Critical\",\n"
        f"  \"category\": \"Medical\" or \"Fire\" or \"Traffic\" or \"Police\" or \"Rescue\",\n"
        f"  \"recommended_units\": [\"Unit Name 1\", \"Unit Name 2\"],\n"
        f"  \"rationale\": \"A concise 1-sentence reasoning for your dispatch choice.\"\n"
        f"}}"
    )
    
    response = call_gemini("You are an emergency dispatch AI system.", prompt)
    
    try:
        cleaned = response.strip()
        if cleaned.startswith("```json"):
            cleaned = cleaned[7:]
        if cleaned.endswith("```"):
            cleaned = cleaned[:-3]
        parsed = json.loads(cleaned.strip())
    except Exception as e:
        logger.error(f"Failed to parse triage JSON: {e}")
        parsed = {
            "severity": "Medium",
            "category": "Rescue",
            "recommended_units": [available_units[0]] if available_units else [],
            "rationale": "Standard default response dispatch."
        }

    # Update incident fields
    incident["severity"] = parsed.get("severity", "Medium")
    incident["category"] = parsed.get("category", "Rescue")
    incident["recommended_units"] = parsed.get("recommended_units", [])
    incident["rationale"] = parsed.get("rationale", "")
    
    # Save back to state
    ctx.state["incidents"] = incidents
    ctx.state["triage_result"] = parsed
    ctx.state["resource_status"] = resources

    msg = (
        f"🚨 **Triage Alert: {inc_id}**\n\n"
        f"• **Severity**: {incident['severity']}\n"
        f"• **Category**: {incident['category']}\n"
        f"• **Recommended Units**: {', '.join(incident['recommended_units'])}\n"
        f"• **Rationale**: {incident['rationale']}\n"
    )
    yield Event(
        content=types.Content(role="model", parts=[types.Part.from_text(text=msg)]),
        state={
            "incidents": incidents,
            "triage_result": parsed
        }
    )
    yield Event(output=parsed)


async def dispatcher_review(ctx: Context, node_input: Any):
    """Pauses the workflow for manual dispatcher approval or reallocation."""
    if isinstance(node_input, str) and (node_input == "READY" or node_input == "ERROR"):
        yield Event(route="skip")
        return

    inc_id = ctx.state.get("active_incident_id")
    triage = ctx.state.get("triage_result", {})
    
    decision = None
    override_units = []
    
    if ctx.resume_inputs:
        raw_input = None
        if "dispatch_approval" in ctx.resume_inputs:
            raw_input = ctx.resume_inputs["dispatch_approval"]
        elif "decision" in ctx.resume_inputs:
            raw_input = ctx.resume_inputs["decision"]
            
        if isinstance(raw_input, str):
            cleaned = raw_input.strip().lower()
            if cleaned == "approve" or cleaned == "yes" or cleaned == "sign":
                decision = "approve"
            elif cleaned.startswith("override "):
                decision = "override"
                units_part = raw_input[9:]
                override_units = [u.strip() for u in units_part.split(",")]
        elif isinstance(raw_input, dict):
            decision = raw_input.get("decision")
            override_units = raw_input.get("units", [])

    if decision is None:
        if ctx.state.get("auto_dispatch", True):
            logger.info(f"Auto-dispatch enabled. Bypassing human validation for {inc_id}.")
            decision = "approve"
        else:
            rec_units = triage.get("recommended_units", [])
            msg = (
                f"⚡ **DECISION SUPPORT: AI Recommended Route for {inc_id}**\n\n"
                f"The AI suggests dispatching the following units: **{', '.join(rec_units)}**\n"
                f"Rationale: *{triage.get('rationale', '')}*\n\n"
                f"Please enter your command:\n"
                f"• Type **`approve`** to authorize the recommended dispatch route.\n"
                f"• Type **`override [Unit 1, Unit 2]`** to customize the dispatch (e.g., `override Ambulance A, Police Cruiser 1`)."
            )
            logger.info(f"Dispatch paused. Awaiting human validation for {inc_id}.")
            yield RequestInput(interrupt_id="dispatch_approval", message=msg)
            return

    yield Event(
        route="dispatch",
        output={"decision": decision, "override_units": override_units}
    )


def dispatch_units(ctx: Context, node_input: dict):
    """Updates unit statuses and marks them en route."""
    decision = node_input.get("decision")
    override_units = node_input.get("override_units", [])
    
    inc_id = ctx.state.get("active_incident_id")
    incidents = ctx.state.get("incidents", [])
    incident = next((inc for inc in incidents if inc["id"] == inc_id), None)
    if not incident:
        yield Event(output="ERROR")
        return
        
    resources = ctx.state.get("resource_status", {})
    
    if decision == "approve":
        dispatched = list(incident["recommended_units"])
        status_lbl = "Dispatched"
    else:
        dispatched = [u for u in override_units if u in resources]
        status_lbl = "Overridden"

    # Calculate response duration based on severity and category
    severity = incident.get("severity", "Medium")
    category = incident.get("category", "Rescue")
    
    base_durations = {
        "Critical": 90,
        "High": 65,
        "Medium": 45,
        "Low": 25
    }
    base = base_durations.get(severity, 45)
    
    category_offsets = {
        "Fire": 15,
        "Rescue": 10,
        "Traffic": 5,
        "Police": -5,
        "Medical": -10
    }
    offset = category_offsets.get(category, 0)
    
    import random
    duration = base + offset + random.randint(-5, 5)
    duration = max(15, duration)  # Ensure a minimum response time
    
    incident["release_time_left"] = duration

    for u in dispatched:
        if u in resources:
            resources[u]["status"] = "En Route"
            resources[u]["eta"] = duration
        
    incident["dispatched_units"] = dispatched
    incident["status"] = status_lbl
    
    ctx.state["incidents"] = incidents
    ctx.state["resource_status"] = resources
    ctx.state["status"] = status_lbl
    
    msg = (
        f"🚒 **Dispatch Confirmed: {inc_id}**\n\n"
        f"The following units are now **En Route**:\n"
        f"{', '.join([f'• **{u}**' for u in dispatched])}\n"
    )
    yield Event(
        content=types.Content(role="model", parts=[types.Part.from_text(text=msg)]),
        state={
            "incidents": incidents,
            "resource_status": resources,
            "status": status_lbl
        }
    )
    yield Event(output=incident)


FALLBACK_PLAYBOOKS = {
    "Fire": (
        "- Establish a safety perimeter and evacuate adjacent structures.\n"
        "- Connect to nearest hydrants and deploy hose lines for fire suppression.\n"
        "- Conduct search and rescue for occupants and set up medical triage station."
    ),
    "Medical": (
        "- Secure scene and establish immediate contact with patients.\n"
        "- Begin basic life support / triage and prepare for transport.\n"
        "- Coordinate with nearest trauma center and report vitals."
    ),
    "Traffic": (
        "- Position emergency vehicles to shield the crash scene and divert traffic.\n"
        "- Assess vehicles for fuel leaks, hazards, and passenger injuries.\n"
        "- Clear debris from the roadway and coordinate towing services."
    ),
    "Police": (
        "- Establish containment around the incident perimeter.\n"
        "- Attempt verbal de-escalation and assess threat level.\n"
        "- Secure evidence and document eyewitness statements."
    ),
    "Rescue": (
        "- Perform structural assessment and stabilize scene before entry.\n"
        "- Deploy specialized extrication equipment to free trapped individuals.\n"
        "- Render immediate field first aid and prepare for transport."
    )
}


def generate_playbook(ctx: Context, node_input: Any):
    """Generates the step-by-step responder playbook using Gemini."""
    if not isinstance(node_input, dict) or "id" not in node_input:
        yield Event(output="ERROR")
        return

    inc_id = node_input["id"]
    description = node_input["description"]
    units = node_input["dispatched_units"]
    category = node_input["category"]
    
    prompt = (
        f"You are a Crisis Response Playbook Specialist. Write a step-by-step Crisis Response Playbook "
        f"following official emergency services standard operating procedures (SOPs) for the '{category}' category.\n\n"
        f"Incident details:\n"
        f"- ID: {inc_id}\n"
        f"- Category: {category}\n"
        f"- Description: \"{description}\"\n"
        f"- Dispatched Units: {', '.join(units)}\n\n"
        f"Format your output in a professional markdown list with exactly 3 key chronological, action-oriented directives.\n"
        f"Tailor the actions to the following operational standards:\n"
        f"- **Medical**: Patient primary assessment, life support/stabilization, and preparing/coordinating trauma transport.\n"
        f"- **Fire**: Staging/perimeter control, active suppression/ventilation, and exposure protection.\n"
        f"- **Traffic**: Shielding the crash zone with responder vehicles, debris/hazard management (fuel leaks), and traffic diversion.\n"
        f"- **Police**: Perimeter containment/securing the scene, threat de-escalation/neutralization, and witness/evidence logging.\n"
        f"- **Rescue**: Structural or vehicle stabilization, specialized extraction tool deployment, and field first aid.\n\n"
        f"Ensure the instructions are concise, highly authoritative, and immediately actionable for the dispatched units: {', '.join(units)}."
    )
    
    system_inst = "You are a crisis responder team leader."
    playbook_text = call_gemini(system_inst, prompt)
    
    # Check if we hit rate limits or got an invalid response
    if not playbook_text or playbook_text.strip() == "{}" or len(playbook_text.strip()) < 10:
        fallback = FALLBACK_PLAYBOOKS.get(category, (
            "- Establish staging area and secure the immediate scene.\n"
            "- Coordinate search, rescue, and hazard containment actions.\n"
            "- Inform dispatch of initial size-up and request additional resources if needed."
        ))
        playbook_text = fallback
        
    # Update incident and resources
    incidents = ctx.state.get("incidents", [])
    incident = next((inc for inc in incidents if inc["id"] == inc_id), None)
    if incident:
        incident["playbook"] = playbook_text
        incident["status"] = "Active"
        
    ctx.state["incidents"] = incidents
    ctx.state["playbook"] = playbook_text
    ctx.state["status"] = "Active"
    
    msg = (
        f"📋 **Crisis Response Playbook for {inc_id}**:\n\n"
        f"{playbook_text}\n\n"
        f"--- \n"
        f"📢 Incident is now **Active**. First responders have been deployed."
    )
    
    yield Event(
        content=types.Content(role="model", parts=[types.Part.from_text(text=msg)]),
        state={
            "incidents": incidents,
            "playbook": playbook_text,
            "status": "Active"
        }
    )
    yield Event(output=playbook_text)


def skip_node(ctx: Context, node_input: Any):
    """Helper node to end runs that require no dispatch (e.g., /start)."""
    yield Event(output="DONE")

# ==========================================================
# Graph Definition
# ==========================================================

parse_incident_node = FunctionNode(func=parse_incident, name="parse_incident")
triage_incident_node = FunctionNode(func=triage_incident, name="triage_incident")
dispatcher_node = FunctionNode(func=dispatcher_review, name="dispatcher_review", rerun_on_resume=True)
dispatch_node = FunctionNode(func=dispatch_units, name="dispatch_units")
playbook_node = FunctionNode(func=generate_playbook, name="generate_playbook")
skip_node_obj = FunctionNode(func=skip_node, name="skip_node")

edges = [
    Edge(from_node=START, to_node=parse_incident_node),
    Edge(from_node=parse_incident_node, to_node=triage_incident_node),
    Edge(from_node=triage_incident_node, to_node=dispatcher_node),
    
    # Routing edges from dispatcher review
    Edge(from_node=dispatcher_node, to_node=dispatch_node, route="dispatch"),
    Edge(from_node=dispatcher_node, to_node=skip_node_obj, route="skip"),
    
    # Enforce path to playbook
    Edge(from_node=dispatch_node, to_node=playbook_node),
]

root_agent = Workflow(
    name="guardianroute_simulation", edges=edges, state_schema=DispatchState
)

app = App(
    root_agent=root_agent,
    name="app",
    resumability_config=ResumabilityConfig(is_resumable=True),
)
