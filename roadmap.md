# Strengthening GuardianRoute: Roadmap for Rigorous Evaluation, Governance, and Operational Realism

***

## 1. Purpose and Scope

GuardianRoute is an AI-assisted decision-support and mutual-aid coordination console for municipal emergency dispatch, built on Google’s Agent Development Kit (ADK) 2.0 and deployed on Google Cloud Run. Its current iteration demonstrates strong architectural design, human-in-the-loop control, and preliminary simulation-based evaluation.

This document outlines concrete next steps to deepen GuardianRoute’s rigor across four dimensions:

- Evaluation and benchmarking  
- AI risk management and governance (with reference to ISO/IEC 23894)  
- Operational realism in dispatch and routing  
- Documentation, observability, and reproducibility

The goal is to transition GuardianRoute from a capstone-level prototype into a system that could credibly underpin pilots, research collaborations, or public-sector innovation projects.

***

## 2. Evaluation and Benchmarking Roadmap

### 2.1 Formalize the Evaluation Framework

Next steps:

- Define explicit evaluation objectives (e.g., dispatch latency reduction, triage accuracy, saturation recovery time, mutual-aid utilization).
- Specify measurable KPIs and their data sources (logs, simulations, synthetic datasets).  
- Separate “demo metrics” from “benchmark metrics” and document their limitations and assumptions.

Outputs:

- Evaluation plan section in the README and a standalone evaluation.md.  
- Clear distinction between illustrative numbers and reproducible benchmarks.

### 2.2 Introduce Structured Benchmarks

Next steps:

- Implement task-level evaluation pipelines for at least three tasks:
  - Triage classification (incident type + severity).  
  - Resource allocation accuracy (unit type, number, and prioritization).  
  - Playbook quality (alignment with SOPs and constraint adherence).
- Use reproducible test suites (JSON or CSV incident sets) with:
  - Ground-truth labels for triage and resource allocation.  
  - Reference SOP templates for playbooks.

Outputs:

- Benchmark datasets checked into the repository (e.g., data/eval_incidents.csv).  
- Scripts/notebooks to run and report benchmark results with versioned outputs.

### 2.3 Strengthen Simulation-Based Evaluation

Next steps:

- Replace the current stress-test with a basic discrete-event or queueing simulation:
  - Model incident arrivals using stochastic processes (e.g., Poisson arrival rates per category).  
  - Model service times and travel times with distributions informed by public EMS dispatch studies where available.
- Simulate both:
  - A rules-based baseline (non-AI system with static mutual-aid protocols).  
  - GuardianRoute’s AI-assisted orchestration.

Outputs:

- Simulation engine module (e.g., guardianroute/sim).  
- Comparative plots/tables for:
  - Average decision time  
  - Queue lengths  
  - Saturation durations  
  - Mutual-aid utilization rates  

### 2.4 Address Evaluation Robustness

Next steps:

- Introduce sensitivity analysis:
  - Vary incident arrival rates, travel-time assumptions, and saturation thresholds.  
  - Observe how GuardianRoute’s performance changes under different stress regimes.  
- Document failure modes of the simulation (e.g., unrealistic assumptions, absence of geographic constraints).

Outputs:

- “Assumptions and Limitations” section in evaluation.md.  
- Summary of sensitivity analysis results to prevent over-claiming performance.

***

## 3. AI Risk Management and Governance (ISO/IEC 23894 Lens)

ISO/IEC 23894 provides lifecycle guidance for identifying, assessing, and mitigating AI risks, emphasizing transparency, traceability, and continuous monitoring. GuardianRoute already incorporates human oversight and audit logging; the next step is to formalize this within an AI risk management framework.

### 3.1 Establish a System-Level Risk Register

Next steps:

- Identify AI-specific risk sources across the lifecycle:
  - Triage misclassification (false critical, missed critical).  
  - Unsuitable resource recommendations (wrong unit type, under- or over-response).  
  - Explainability failures (misleading or incomplete rationales).  
  - Data quality issues (noisy incident descriptions, partial information).
- Assess each risk for:
  - Likelihood  
  - Impact on individuals (dispatchers, citizens)  
  - Cascading effects (delayed response, resource misallocation).
- Document risk treatments (mitigation and controls) already present:
  - Human-in-the-loop interrupt gate.  
  - Manual override capability.  
  - Auto-dispatch limited to low-severity incidents.

Outputs:

- A risk_register.md aligned with ISO/IEC 23894 categories (risk sources, events, impacts, controls).

### 3.2 Define Operational Risk Controls and Thresholds

Next steps:

- Introduce confidence thresholds for triage decisions:
  - Below a defined confidence level, force manual triage or downgrade autonomy.  
- Implement “safe failure modes”:
  - Fallback to manual-only dispatch if models are unavailable or unstable.  
  - Rate limiting and back-off strategies when external AI services fail (e.g., 429s).
- Add key risk indicators (KRIs), such as:
  - Rate of dispatcher overrides vs AI recommendations.  
  - Frequency of triage label corrections.  
  - Incidents flagged as “review needed” due to anomalies.

Outputs:

- Documented thresholds, KRIs, and fallback behavior in governance.md.  
- UI cues and logs for when the system is in degraded or manual-only mode.

### 3.3 Strengthen Transparency and Traceability

Next steps:

- Ensure each AI decision is:
  - Logged with inputs, outputs, rationale, and dispatcher actions.  
  - Linked to a unique incident identifier and timestamp.
- Standardize rationale templates:
  - Make clear which parts are rule-based vs LLM-generated.  
  - Highlight uncertainty when applicable.

Outputs:

- Traceability model diagram and description (e.g., “Decision Lineage” section).  
- Enhanced audit trail fields to support post-hoc analysis and governance reviews.

### 3.4 Integrate Continuous Monitoring

Next steps:

- Define monitoring metrics aligned with the standard’s guidance:
  - Performance metrics (accuracy, latency).  
  - Risk metrics (override rates, near-misses, anomalies).
- Implement periodic risk reviews:
  - Use logged data to detect drift in triage accuracy or changes in dispatcher behavior.  
  - Trigger governance reviews when KRIs exceed thresholds.

Outputs:

- Monitoring plan documented in governance.md.  
- Hooks for future integration with observability stacks (e.g., OpenTelemetry, logging dashboards), in line with agent observability guidance from the course.

***

## 4. Operational Realism and Domain Fidelity

To move beyond illustrative scenarios, GuardianRoute should model more realistic dispatch constraints.

### 4.1 Enhance Routing and Travel-Time Modeling

Next steps:

- Integrate basic map-based routing:
  - Use open routing services (e.g., OSRM) or standard APIs for travel-time estimation.  
  - Model distance, road networks, and traffic conditions.  
- Replace fixed durations with:
  - Distributions derived from public EMS or fire service performance data where available.

Outputs:

- Routing module with configurable parameters.  
- Updated UI visualizations showing realistic routes and ETAs.

### 4.2 Model Resource Constraints and Specializations

Next steps:

- Introduce attributes such as:
  - Unit capabilities (equipment, staffing level, specialty).  
  - Jurisdiction boundaries and mutual-aid agreements.  
- Ensure recommendations respect:
  - Legal/contractual limitations on cross-jurisdiction borrowing.  
  - Minimum coverage constraints (e.g., at least one unit remains in a given area).

Outputs:

- Extended unit schema with capabilities and jurisdiction fields.  
- Constraint-aware allocation logic and documentation of underlying assumptions.

### 4.3 Expand Scenarios and Edge Cases

Next steps:

- Design scenario sets to cover:
  - Conflicting critical incidents.  
  - Simultaneous calls in under-served areas.  
  - Ambiguous or incomplete incident descriptions.  
- Use these scenarios in both:
  - Evaluation pipelines.  
  - Demo scripts to showcase realistic failure modes and recovery strategies.

Outputs:

- Scenario library (e.g., scenarios/*.json) used in testing and demonstrations.  
- Documentation of how GuardianRoute behaves under these edge conditions.

***

## 5. Documentation, Observability, and Reproducibility

The Kaggle AI Agents Intensive emphasizes observability, logging, and tracing as core components of agent systems, alongside clear write-ups. Strengthening these areas will make GuardianRoute easier to assess, adopt, and extend.

### 5.1 Refine Technical and Governance Documentation

Next steps:

- Reorganize documentation into:
  - architecture.md (system diagram, data flows, ADK graph).  
  - governance.md (HITL design, risk controls, oversight model).  
  - evaluation.md (benchmarks, simulations, limitations).  
- Align documentation with ISO/IEC 23894’s lifecycle stages (planning, data, development, testing, deployment, operation, retirement).

Outputs:

- Clear document set that external reviewers can navigate quickly.  
- Explicit mapping of GuardianRoute features to standard principles and competition goals.

### 5.2 Improve Observability and Logging

Next steps:

- Enrich logs with:
  - Structured event types (triage_decision, dispatch_recommendation, dispatcher_override).  
  - Correlation IDs to trace multi-step workflows (incident lifecycle).
- Prepare for integration with:
  - Metrics dashboards (latency, throughput, errors).  
  - Tracing tools for workflow visualization.

Outputs:

- Logging schema documentation.  
- Initial metrics collection scripts or configuration.

### 5.3 Ensure Reproducibility

Next steps:

- Provide:
  - One-click or scripted setup for simulations and evaluation runs.  
  - Versioned configuration files for benchmarks (model versions, thresholds, seeds).  
- Include:
  - Example notebooks or scripts that reproduce headline metrics from the README.

Outputs:

- Reproducible evaluation pipeline, suitable for peer review or collaboration.  
- Clear path for external teams to validate and extend GuardianRoute.

***

## 6. Collaboration and Pilot Opportunities

To further increase rigor and relevance, GuardianRoute can be developed in partnership with domain stakeholders.

Next steps:

- Seek collaboration with:
  - Academic or public-sector research groups working on AI for emergency dispatch.
  - Training centers or simulation labs that run dispatcher exercises.
- Pilot GuardianRoute as:
  - A training companion for simulated calls.  
  - A research platform for studying AI-assisted dispatch decision-making under controlled conditions.

Outputs:

- Joint evaluation plans with external partners.  
- Real-world feedback to refine constraints, UX, and governance mechanisms.

***

## 7. Conclusion

GuardianRoute already demonstrates a strong foundation in architecture, human-in-the-loop control, and initial performance evaluation. By following this roadmap—formalizing benchmarks, embedding ISO/IEC 23894-aligned AI risk management, enhancing operational realism, and strengthening observability and documentation—the system can evolve into a credible, research-ready and governance-aware platform for AI-assisted municipal emergency dispatch.
