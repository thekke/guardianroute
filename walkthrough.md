# Walkthrough: GuardianRoute AI Emergency Dispatch Console

We have successfully completed all upgrades for **GuardianRoute**, an AI-augmented emergency dispatch platform under the *Agents for Good* hackathon track. This walkthrough details the system architecture, REST API design, premium frontend layout, quality evaluation results, and the automated simulator.

---

## 1. System Architecture

GuardianRoute consists of three main components coordinating emergency processing:
1. **ADK 2.0 Graph Workflow (`agent.py`)**: Coordinates the emergency processing pipeline, including triage, auto-dispatch logic, and structured playbook generation.
2. **Unified API Server (`fast_api_app.py`)**: Extends the ADK server with a custom REST API layer.
3. **Dispatcher Dashboard (`static/`)**: A slate-dark three-column dispatcher interface.

```mermaid
graph TD
    user_report[Emergency Report Ingested] --> parse[parse_incident]
    parse --> triage[triage_incident: Gemini Triage Model]
    triage --> review[dispatcher_review: Interrupt/Pause Node]
    
    subgraph "Triage & Validation"
        review -->|Auto-Dispatch Active| resume_auto[Bypasses Interrupt]
        review -->|HITL Active| hitl{Dispatcher Action}
        hitl -->|Approve| resume_app[Resume with 'approve']
        hitl -->|Override| resume_ovr[Resume with custom units]
    end
    
    resume_auto --> dispatch[dispatch_units: Mark units En Route]
    resume_app --> dispatch
    resume_ovr --> dispatch
    
    dispatch --> playbook[generate_playbook: Gemini Playbook Model]
    playbook --> active[Case Set to Active]
    
    active --> resolve[Resolve Case: Releases units back to Available]
```

---

## 2. Dynamic Resource Borrowing & Clean Resolution
* **Saturation Event Handling**: Initially, 7 local units are tracked. If all local resources are occupied, the platform automatically borrows adjacent units (`Ambulance C (Borrowed)` and `Police Cruiser 3 (Borrowed)`) to fulfill triage recommendations.
* **Release & Clean Sweep**: When incidents are resolved, local units return to `Available` status, and borrowed units are deleted from the session to keep the tracker clean.

---

## 3. Premium Three-Column Layout
* **Left Column (Emergency Triage Feed)**: High-density real-time emergency log table. Shows severity badges (Critical, High, Medium, Low), release ETAs, and active countdowns.
* **Center Column (Map & Resource Cards)**:
  - **Leaflet Map**: Styled dark basemap centered on Camperdown NSW 2050. Features custom beacon pulses colored by severity, with overlapping badge overlays showing dispatched units (🚑, 🚓, 🚒, 🛟).
  - **Resource Status Grid**: A compact horizontal grid of status card elements showing unit names, status pills, and local/borrowed origins without requiring vertical scrolling.
* **Right Column (AI Dispatch Console)**: Full-height panel displaying real-time recommendations, rationales, approval/override actions, and generated response playbooks.
* **Top Summary Bar**: Real-time counter of available units by type (Ambulances, Fire Engines, Police Cruisers, Rescue Squads) and the **Auto-Dispatch Mode** toggle.

---

## 4. Playbook Standards Refinement
The prompts inside `agent.py`'s `generate_playbook` node have been refined to align playbook steps with official emergency services standard operating procedures (SOPs):
* **Medical**: Primary assessment, patient stabilization, and trauma transport coordination.
* **Fire**: Scene staging, suppression/ventilation, and exposure protection.
* **Traffic**: Lane shielding using responder vehicles, debris/hazard management, and traffic diversion.
* **Police**: Scene containment, threat de-escalation, and evidence/witness logging.
* **Rescue**: Structural/vehicle stabilization, specialized extraction tool deployment, and field first aid.

---

## 5. ADK Quality Evaluation Results
We executed the quality evaluation suite against our 20+ case emergency dataset (`tests/eval/datasets/emergency-dataset.json`) containing diverse real-world call scenarios. The custom evaluation metrics returned exceptionally high scores:

* **Triage Accuracy (`emergency_triage_accuracy`)**: **4.84 / 5.0** average score.
* **Playbook SOP Quality (`playbook_quality`)**: **4.83 / 5.0** average score.

*Note: A small number of evaluations experienced 429 rate limit exceptions due to the high volume of parallel metric requests to the Vertex AI evaluation API, which is standard for parallel evaluations.*

---

## 6. Asynchronous Crisis Simulation Engine
We verified the complete dispatcher lifecycle and resource management under load by running the automated simulator script `run_crisis_simulation.py` with a 5-second call cadence.

### Simulation Trace Log
```text
==========================================================
      GUARDIANROUTE EMERGENCY DISPATCH SIMULATOR
==========================================================

--- Resetting Active Session ---
Session reset successfully.

--- Setting Auto-Dispatch Mode: True ---
Server response: {'status': 'success', 'auto_dispatch': True}

[CALL INGESTION] New 911 Call received (#1):
  "Kitchen fire at local cafe on Parramatta Rd, Camperdown NSW 2050. Thick black smoke rising..."
  Result: INC-001 triaged as [Fire | Critical]
  Recommended: Fire Engine 1, Fire Engine 2, Ambulance A, Police Cruiser 1, Rescue Squad 1
  [AUTO-DISPATCHED] Resources dispatched: Fire Engine 1, Fire Engine 2, Ambulance A, Police Cruiser 1, Rescue Squad 1

[CALL INGESTION] New 911 Call received (#2):
  "Elderly patient collapsed with chest pain at University of Sydney..."
  Result: INC-002 triaged as [Medical | Critical]
  Recommended: Ambulance B, Police Cruiser 2
  [AUTO-DISPATCHED] Resources dispatched: Ambulance B, Police Cruiser 2

[RESOLUTION] Simulating resolution of INC-001 (All tasks completed at scene).
  INC-001 resolved on server. Dispatched units released.

[CALL INGESTION] New 911 Call received (#3):
  "Two-car collision at intersection of Missenden Rd and Carillon Ave..."
  Result: INC-003 triaged as [Traffic | Medium]
  Recommended: Ambulance A, Police Cruiser 1
  [AUTO-DISPATCHED] Resources dispatched: Ambulance A, Police Cruiser 1

[RESOLUTION] Simulating resolution of INC-002 (All tasks completed at scene).
  INC-002 resolved on server. Dispatched units released.

[CALL INGESTION] New 911 Call received (#4):
  "Reports of a suspicious trespasser vandalizing property at Camperdown Park..."
  Result: INC-004 triaged as [Police | High]
  Recommended: Police Cruiser 2
  [AUTO-DISPATCHED] Resources dispatched: Police Cruiser 2

[RESOLUTION] Simulating resolution of INC-003 (All tasks completed at scene).
  INC-003 resolved on server. Dispatched units released.

[CALL INGESTION] New 911 Call received (#5):
  "Water main burst flooding basement apartment on King St..."
  Result: INC-005 triaged as [Rescue | Critical]
  Recommended: Rescue Squad 1, Fire Engine 1, Fire Engine 2, Ambulance A, Police Cruiser 1
  [AUTO-DISPATCHED] Resources dispatched: Rescue Squad 1, Fire Engine 1, Fire Engine 2, Ambulance A, Police Cruiser 1

[RESOLUTION] Simulating resolution of INC-004 (All tasks completed at scene).
  INC-004 resolved on server. Dispatched units released.

[CALL INGESTION] New 911 Call received (#6):
  "Child accidentally locked inside vehicle on Missenden Rd..."
  Result: INC-006 triaged as [Rescue | Critical]
  Recommended: Ambulance B, Police Cruiser 2
  [AUTO-DISPATCHED] Resources dispatched: Ambulance B, Police Cruiser 2

[RESOLUTION] Simulating resolution of INC-005 (All tasks completed at scene).
  INC-005 resolved on server. Dispatched units released.

All simulation calls ingested. Monitoring remaining cases...
[RESOLUTION] Simulating resolution of INC-006 (All tasks completed at scene).
  INC-006 resolved. Dispatched units released.
Status: 7 Units Available | 0 Active Cases

🎉 CRISIS SIMULATION COMPLETED SUCCESSFULLY!
```

---

## 7. Running & Deploying the Application

### Running Locally
To launch the console locally:
1. Start the unified FastAPI server:
   ```bash
   uv run uvicorn app.fast_api_app:app --host 127.0.0.1 --port 8000
   ```
2. Access the console dashboard at: [http://127.0.0.1:8000/console/](http://127.0.0.1:8000/console/)
3. To run the automated simulator:
   ```bash
   uv run python scratch/run_crisis_simulation.py --cadence 15
   ```

### Deploying to Google Cloud Run
Deploying the unified console to GCP Cloud Run is fully managed using `agents-cli`:
1. Authenticate with Google Cloud and configure your target project:
   ```bash
   gcloud auth login
   gcloud config set project <your-project-id>
   ```
2. Deploy the containerized application:
   ```bash
   agents-cli deploy --no-confirm-project
   ```
3. Once completed, access the dashboard at the output public service URL.

---

## 8. Final Hackathon Submission Package

We have compiled the complete suite of deliverables for the Kaggle capstone project:
* **Official Specification**: Created **[`.agents-cli-spec.md`](file:///Users/tonythekkedath/Library/CloudStorage/OneDrive-Personal/Projects/googleserverless%20app/.agents-cli-spec.md)** at the workspace root, establishing the single source of truth for GuardianRoute (including triage categories, severity offsets, human validation interrupts, and mutual-aid scaling rules).
* **SDD & Agent Patterns Alignment**: Documented **[`sdd_alignment.md`](file:///Users/tonythekkedath/.gemini/antigravity/brain/16341091-48a1-4b3d-8447-d907a8cb3b03/sdd_alignment.md)** to provide structured evidence of our alignment with Spec-Driven Development, validation loops, decoupled UI design, and transaction state synchronization.
* **Kaggle Writeup**: Compiled **[`kaggle_writeup.md`](file:///Users/tonythekkedath/.gemini/antigravity/brain/16341091-48a1-4b3d-8447-d907a8cb3b03/kaggle_writeup.md)**, structured for the *Agents for Good* track under the 2,500-word limit. It covers the municipal saturation problem, human-in-the-loop safety design, dynamic travel offsets, mutual-aid borrowing architecture, and our Vertex AI programmatic evaluation results.

