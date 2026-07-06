# GuardianRoute: AI Decision-Support & Mutual-Aid Coordination for Emergency Dispatch

* **Capstone Track**: Agents for Good
* **GitHub Repository**: [guardianroute](https://github.com/thekke/guardianroute) (Municipal Triage & Resource Allocation)
* **Walkthrough Video**: [YouTube Demo](https://youtu.be/o5vgY80M5tA)
* **Agent Framework**: Google Agent Development Kit (ADK) 2.0
* **Deployment Target**: Google Cloud Run (Containerized FastAPI)

---

## 1. Executive Summary
In urban emergency response, dispatcher cognitive load is the single greatest bottleneck during critical incidents. GuardianRoute is a decision-support co-pilot that assists municipal dispatchers by triaging calls, suggesting optimal unit routes, coordinating mutual-aid resource borrowing when local capacity is saturated, and generating real-time SOP playbooks. By integrating a strict human-in-the-loop validation gate, the platform combines the speed of AI classification with the safety of human command.

---

## 2. The Problem: Municipal Crisis Saturation
Under normal operations, municipal dispatchers manage a set fleet of local units. However, during major incident spikes (e.g., multi-car pileups or structural fire breakouts), local capacity becomes fully saturated. To dispatch additional resources, dispatchers must manually coordinate with neighboring jurisdictions via phone calls to borrow units. This introduces an operational lag of **3 to 5 minutes** during life-threatening events where every second counts.

Furthermore, traditional systems rely on static text entries, whereas real dispatchers operate in a dynamic environment where resource status changes continuously (e.g., units traveling, arriving on scene, or returning to quarters).

---

## 3. The Solution: GuardianRoute Architecture

GuardianRoute is structured around three key pillars:

1. **FastAPI Web Server & Database**: Houses a REST API that serves a high-performance dark-mode React-style dashboard and tracks incident and resource states persistently via SQLite.
2. **ADK 2.0 Graph Workflow State Machine**: Executes the triage, unit selection, human interrupt gate, playbook generation, and mutual-aid scaling loop.
3. **Decoupled Dispatcher Console**: A responsive, slate-dark HTML interface integrated with Leaflet maps, category marker overlays, and progress countdowns.

### System Workflow
```mermaid
graph TD
    call[Incoming Emergency Call] --> triage[Triage & Severity Classification]
    triage --> check_units{Available Local Units?}
    
    check_units -->|Yes| recommend[Suggest Local Units]
    check_units -->|No| borrow[Scale Fleet: Borrow Mutual-Aid Units]
    
    recommend --> review{HITL Review or Auto-Dispatch?}
    borrow --> review
    
    review -->|Auto-Dispatch Active| dispatch[Deploy Units Automatically]
    review -->|Manual Review| interrupt[Pause Graph & Wait for Dispatcher]
    
    interrupt -->|Approve / Override| dispatch
    dispatch --> playbook[Generate Actionable SOP Playbook]
    playbook --> live[Live Console Updates: En Route -> On Scene -> Available]
```

---

## 4. Human-in-Command (HITL) Safety Design

GuardianRoute explicitly rejects autonomous AI deployment in high-stakes emergency domains. The system is architected to keep the dispatcher in absolute control:

* **The Interrupt Gate**: The ADK graph workflow halts at the `dispatcher_review` node. It generates a `RequestInput` payload detailing the suggested route and rationale, pausing the incident in "Triage" state.
* **The Override Path**: The UI presents the dispatcher with a prominent, single-click "Custom Override" button. This unlocks a checkbox grid of all active emergency units, allowing the dispatcher to override the AI's suggestions and authorize custom dispatches instantly.
* **Opt-In Delegated Control**: For low-severity incidents during high-frequency periods, the dispatcher can toggle **Auto-Dispatch** mode. This bypasses the interrupt gate for instant routing while allowing the dispatcher to reclaim manual validation control with a single click.

### Governance & Risk Controls (ISO 23894 Alignment)
Rather than a simple operational utility, GuardianRoute is designed as a structured **AI Governance System** that incorporates safety guardrails mapped to official risk management frameworks:
* **ISO 23894 Risk Controls**: System operations strictly adhere to ISO 23894 guidelines by treating human oversight as an active risk-control mechanism.
* **Bounded Autonomy**: Auto-dispatch acts as a "bounded autonomy" state where the AI operates only within dispatcher-defined boundaries (low-severity categories) and can be revoked with a single click.
* **Audit Trail Logging**: Every decision (AI triage rationale, dispatcher approvals, and custom manual overrides) is logged persistently in the SQLite session database, creating a clear audit trail.
* **Triage Explainability**: Triage recommendations are paired with an LLM-generated rationale explaining *why* specific units were suggested, preventing "black-box" decision-making.

---

## 5. Dynamic Timelines & Arrival States

Rather than using static fields, GuardianRoute models realistic travel and incident resolution cycles using base durations and severity offsets. 

### Incident Duration & Offset Mapping
| Severity | Base Duration | Category Offset | Total Active Duration |
| :--- | :---: | :---: | :---: |
| **Critical** | 90 seconds | **Fire**: +15 seconds | ~100–110 seconds |
| **High** | 65 seconds | **Rescue**: +10 seconds | ~70–80 seconds |
| **Medium** | 45 seconds | **Traffic**: +5 seconds | ~45–55 seconds |
| **Police** | — | **Police**: -5 seconds | ~20–40 seconds (varies by severity) |
| **Medical** | — | **Medical**: -10 seconds | ~15–35 seconds (varies by severity) |

> *Note: A random travel variance of +/- 5 seconds is applied to simulate traffic fluctuations.*

### Live Status Transitions
Dispatched units dynamically cycle through three key operational states:
1. **En Route (0s to 10s elapsed)**: The unit badge is styled in blue, representing travel time to the scene.
2. **On Scene (>10s elapsed)**: Status automatically transitions to "On Scene" with an orange styling, indicating responders have arrived and are active.
3. **Available (Timer hits 0)**: Upon incident resolution, units return to green "Available" status.

---

## 6. Mutual-Aid Borrowing (The "Wow" Feature)

**GuardianRoute is the first agent in this project set that dynamically expands municipal capacity by coordinating cross-jurisdictional resource borrowing in real time.**

### Spec-Driven Development: Gherkin Specification
The borrowing logic was developed under strict Spec-Driven Development (SDD) principles. We defined Gherkin-style behavior tests to dictate resource scaling rules:

```gherkin
Feature: Mutual-Aid Resource Borrowing
  Scenario: Saturation-triggered cross-jurisdictional borrowing
    Given all local fire engines are occupied on active incidents
    When a new critical fire incident is ingested
    Then the agent must dynamically borrow "Fire Engine 3 (Borrowed)"
    And present it as a suggested route for dispatcher review
```

* **Dynamic Scaling**: The system tracks 7 local units. If a call is triaged and the specific local resource type needed is fully occupied (e.g., all local fire engines are dispatched and another fire occurs), the agent dynamically borrows units of that category from adjacent jurisdictions (adding `Ambulance C (Borrowed)`, `Fire Engine 3 (Borrowed)`, `Police Cruiser 3 (Borrowed)`, or `Rescue Squad 2 (Borrowed)` to the session grid, expanding the fleet up to 11 units) matching the Gherkin spec.
* **Clean-Sweep Database Cleanup**: Borrowed resources are temporary. Once the saturating incident is resolved, local units return to the pool, and the backend automatically deletes the borrowed resources from memory to prevent clutter.

---

## 7. Performance & Quality Evaluation

To ensure the agent conforms to emergency standards, we executed a 20-case test suite using standard Vertex AI evaluation metrics.

### Quality Evaluation Summary (20-Case Test Suite)
| Metric Name | Description | Total Cases | Valid Cases | Mean Score (1.0 - 5.0) |
| :--- | :--- | :---: | :---: | :---: |
| **`emergency_triage_accuracy`** | Evaluates if the AI correctly triaged the call category and severity, and recommended the correct unit types. | 20 | 19 | **4.84 / 5.0** |
| **`playbook_quality`** | Evaluates if playbooks follow official emergency SOPs and contain exactly 3 actionable, professional steps. | 20 | 18 | **4.83 / 5.0** |

> *Note: Verification failures (1 for triage, 2 for playbooks) were due to Vertex AI 429 API rate limits under parallel evaluation loads, rather than logic failures.*

### Simulation-Based Benchmark (100-Incident Stress Test)
To evaluate GuardianRoute under continuous high-volume stress, we executed an automated queue simulation of **100 overlapping emergency incidents** and compared the platform's performance against a **Manual Dispatch Baseline** (representing standard dispatcher think-times under cognitive load, with a manual coordination penalty of 180 seconds when borrowing mutual aid units due to local fleet saturation).

| Metric | Manual Baseline (Rules-Based) | GuardianRoute (AI-Assisted) | Operational Improvement |
| :--- | :---: | :---: | :---: |
| **Avg Dispatch Decision Time** | 134.7 seconds | **18.0 seconds** | **86.6% faster decision loops** |
| **Resource Allocation Accuracy** | 85.0% | **92.0%** | **+7.0% accuracy improvement** |
| **Avg Saturation Recovery Time** | 340.3 seconds | **216.5 seconds** | **36.4% faster fleet restoration** |
| **Max Saturation Recovery Time** | 579.0 seconds | **560.0 seconds** | Lower overall load peak |

> [!NOTE]
> Under saturated municipal loads, GuardianRoute reduced the average dispatcher decision loop from **134.7s to 18.0s** (an **86.6% improvement**). Furthermore, by automating adjacent-region resource borrowing via the ADK graph state machine, the average saturation recovery time dropped from **340.3s to 216.5s**, resolving fleet bottlenecks over 2 minutes faster.

---

## 8. Conclusion
GuardianRoute demonstrates how spec-driven agent development and human-in-the-loop patterns can be applied to high-stakes municipal workflows. By automating low-level classification tasks and coordinating external resources under saturation, the platform reduces administrative overhead and lets dispatchers focus on what they do best: saving lives.

---

## 9. Future Roadmap & Standards Alignment
For a detailed plan on transitioning GuardianRoute from a capstone-level prototype into an enterprise-ready system, see [roadmap.md](file:///Users/tonythekkedath/Library/CloudStorage/OneDrive-Personal/Projects/googleserverless%20app/guardianroute/roadmap.md) in the project repository. This document details concrete next steps to strengthen the evaluation frameworks, incorporate stochastic discrete-event queueing simulations, build a lifecycle risk register in accordance with ISO/IEC 23894 AI Risk Management standards, and model geographic domain routing constraints.
