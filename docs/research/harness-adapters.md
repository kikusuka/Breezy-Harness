# Harness adapters: research evaluation for Breezy

**Research date:** 2026-12-24  
**Status:** RESEARCHED / PROPOSED FOR FUTURE EXPERIMENTS — NOT A V1 DEPENDENCY  
**Primary source:** Hugging Face, “Introducing harness adapters: adapt your favorite model to your harness to improve performance and cost” (2026-11-20), https://huggingface.co/blog/harness-adapters-at-scale  
**Supporting artifacts:** model cards and dataset/plugin metadata linked below.

## 1. Executive summary

A harness adapter is a small LoRA adapter trained with reinforcement learning (RL) while a model operates inside the actual target agent harness. The base model weights remain frozen; the adapter learns behaviors that improve performance for a particular model + harness + task distribution.

The central insight is that a general-purpose model may know how to solve a task but still use an unfamiliar harness inefficiently: poor tool selection, unnecessary turns, repeated inspection, or failure to follow environment-specific conventions. Training on trajectories produced by the real harness can teach more effective interaction patterns.

**Relevance to Breezy:** This is a promising long-term way to make supported open models more effective and cheaper to run inside Breezy without training a foundation model from scratch. It is not a shortcut around good runtime design, deterministic tools, permission enforcement, context engineering, or verification.

## 2. What Hugging Face reports

Hugging Face trained separate Qwen3.8-27B LoRA adapters for Pi, OpenCode, and Hermes Agent. The training used the real harnesses rather than a reimplementation of their loops. A proxy recorded the tokens/trajectories between the harness and vLLM.

Headline example under Pi on Terminal-Bench 2.1:
- Base model: about 39% pass@1 and 2.9K average tokens per task.
- Pi-specialized adapter: about 55% pass@1 and 1.5K average tokens per task.

The detailed evaluation reports:
- Pi on SWE-bench Pro hard 51: 39.2% → 64.7%.
- Pi on Terminal-Bench 2.1: +16.3 percentage points.
- Hermes on SWE-bench Pro hard 51: 29.4% → 43.1%.
- Hermes on Terminal-Bench 2.1: 44.7% → 58.8%.
- OpenCode on SWE-bench Pro hard 51: 35.3% → 51.0%.
- OpenCode on Terminal-Bench 2.1: +6.0 points overall; larger gain on the subset not used for checkpoint selection.

These are the authors' reported results. Comparisons should be made between base and adapted model under the **same harness and evaluation conditions**, not across different harness rows.

Primary evidence: Hugging Face blog, evaluation section, https://huggingface.co/blog/harness-adapters-at-scale#final-results and model cards:
- https://huggingface.co/harness-hub/Qwen3.8-27B-pi-adapted
- https://huggingface.co/harness-hub/Qwen3.8-27B-hermes-adapted
- https://huggingface.co/harness-hub/Qwen3.8-27B-super-adapter

## 3. How the training recipe works

The reported pipeline combines:

1. **Real target harness:** Pi 1.5.2, OpenCode 2.2.7, or Hermes Agent v0.22.6 runs as shipped.
2. **Task environments:** Harbor/OpenEnv-compatible tasks, including injected bugs, real GitHub issues, and tasks generated from merged pull requests.
3. **Task validation:** verify reference solutions pass, no-op solutions score lower, known-wrong/canary solutions do not pass, and replay is deterministic.
4. **Difficulty filtering:** sample the base model repeatedly and retain tasks it solves inconsistently. Tasks always solved or never solved provide weak/zero useful GRPO learning signal.
5. **RL optimization:** TRL AsyncGRPOTrainer trains LoRA adapters while the target harness remains in the loop.
6. **Reward:** correctness from the verifier plus a small tool-efficiency bonus.
7. **Safety monitor:** safeagents checks tool calls during training and blocks suspicious behavior.
8. **Held-out evaluation:** compare base and adapted checkpoints under identical harness and budget conditions.

The blog describes a final mixture of 750 harness-adapter RL environments and 300 Termgrade tasks. It reports 598 cumulative training steps, 78,114 samples, and 167M trained tokens. Each final adapter used two NVIDIA B200 GPUs (one for serving, one for training). This is a substantial compute experiment, not a free or low-hardware V1 task.

Primary source: https://huggingface.co/blog/harness-adapters-at-scale

## 4. Critical caveats

- **Not a universal intelligence upgrade:** results are tied to model, harness, task distribution, and evaluation setup.
- **Limited benchmark scope:** the core reported coding evaluations use 89 Terminal-Bench 2.1 tasks and the 51 hardest SWE-bench Pro tasks, with one attempt per task in the described setup.
- **Cross-harness comparisons are confounded:** context compaction differs between harnesses; compare within each harness.
- **Out-of-distribution transfer is weak/uncertain:** on 300 AutomationBench tasks using a different loop, results stayed close to base; Hermes adapter was lower. Do not assume coding improvements generalize to unrelated domains.
- **Reward hacking / bad verifier risk:** the authors explicitly emphasize that an incorrect verifier teaches incorrect behavior. Validate verifiers against known-wrong solutions and deterministic replay.
- **Efficiency reward can over-optimize brevity:** a model that makes fewer calls is not necessarily better. Measure task success, regression rate, correctness, safety, and cost together.
- **Training instability:** the blog reports rollout collapse at a higher learning rate and instability during longer runs. Training needs monitoring and rollback criteria.
- **Reasoning behavior caveat:** authors observed short natural-language text before tool calls in non-thinking mode, which they describe as possible “reasoning leakage.” They consider benchmark results valid but identify follow-up research as necessary.
- **Safety plugin is not the security boundary:** safeagents used task-specific regex/pattern rules. It is a useful training-time monitor, not a replacement for Breezy Core permissions, Runner validation, OS isolation, or human approval.
- **Benchmark selection bias:** the blog notes that the 1/2 super-adapter merge weight was selected on Terminal-Bench, making those figures slightly optimistic.
- **License diligence:** metadata currently labels the adapter model repos Apache-2.0, the harness-adapters dataset BSD-3-Clause, and the safeagents plugin Apache-2.0. Any future reuse must check the exact artifact, base model terms, code dependencies, dataset/task licenses, and notices separately. Do not infer a blanket license for the whole training pipeline.

Primary source caveats and results: https://huggingface.co/blog/harness-adapters-at-scale#open-question-what-did-the-model-really-learn-to-do  
Model/dataset metadata: Hugging Face Hub repo pages linked above and https://huggingface.co/datasets/harness-hub/harness-adapters

## 5. Implications for Breezy

Breezy has a more specific environment than a generic coding agent:
- Theia + Electron desktop.
- Breezy Core mission lifecycle and event journal.
- Core permission gateway and independent Runner.
- Breezy-specific tools and structured mission protocol.
- User-configured models and varying model capabilities.
- Evidence-based verification and safe recovery.

Therefore, an adapter trained for Pi, OpenCode, or Hermes is **not automatically a Breezy adapter**. The learned behaviors may partially transfer, but Breezy's tool schemas, approval flow, event semantics, context strategy, and mission loop are different.

The research supports a future capability called **Breezy Harness Adaptation**:
- Select a supported base model.
- Capture safe, consented, reproducible mission trajectories from Breezy's real runtime.
- Identify repeated inefficiencies and failure modes.
- Build deterministic task environments and strong independent verifiers.
- Train a small adapter offline for the exact model + Breezy runtime + task family.
- Evaluate against the unchanged base model under identical budgets.
- Let users opt in to install/select the adapter where the runtime supports it.

This could become a differentiator: Breezy learns to operate its own tools more effectively, instead of relying solely on longer system prompts.

## 6. Recommended staged plan

### Stage A — Before training: instrumentation and baseline (after V1)

Record structured, privacy-conscious mission telemetry:
- model identifier/revision and inference settings;
- harness/runtime version and tool schema version;
- task family and difficulty;
- tool proposal, policy decision, approval result, dispatch and result;
- retry/redirect/compaction counts;
- tokens, latency, tool count, and budget consumption;
- verifier result and evidence provenance;
- whether the user had to intervene.

Do not collect secrets, raw private source by default, or personal data unnecessarily. Make collection transparent and controllable. Redact credentials and sensitive file content.

Build an evaluation set from synthetic fixtures, permissively licensed tasks, and user-consented tasks. Keep held-out repositories/tasks separate from training.

### Stage B — Diagnose before adapting

Classify failure trajectories:
- **Knowledge gap:** model lacks domain facts or coding knowledge.
- **Harness mismatch:** model misuses tool interface, protocol, workspace state, or lifecycle.
- **Context failure:** relevant information was omitted, stale, or over budget.
- **Tool/runtime defect:** tool is incorrect, flaky, slow, or poorly specified.
- **Verifier defect:** tests accept wrong work or reject correct work.
- **Planning/reasoning failure:** task decomposition or diagnosis is wrong.
- **Permission/safety block:** action correctly denied or policy is too restrictive.

Only repeated, measurable harness-specific patterns should become adapter training targets. Fix tool/API design and context defects directly instead of trying to train around broken infrastructure.

### Stage C — Small offline experiment

Do not start with a 27B model or multi-GPU RL. First:
- choose one small, adapter-compatible open model with permissive terms;
- choose one narrow task family (e.g. repository navigation and safe read/test/fix loop);
- use a deterministic, isolated evaluation environment;
- establish baseline success, regression, token, tool-call, latency, and safety metrics;
- validate every reward/verifier with known-good and known-bad solutions;
- compare prompt/tool improvements against LoRA adaptation;
- keep a held-out task set and publish reproducible results.

Training may still require meaningful GPU compute. Investigate local/low-cost options only after measuring the smallest useful experiment; do not assume consumer hardware can reproduce the 27B run.

### Stage D — Runtime support

Only after evidence:
- add optional adapter metadata to model configuration;
- validate base-model identity and adapter compatibility;
- version adapters against tool schemas, mission protocol, and harness versions;
- make adapters opt-in and reversible;
- never allow an adapter to change permissions or bypass Core;
- retain the base model as fallback only when the user explicitly chooses it (no silent provider/model substitution);
- benchmark regression and safety before making an adapter available.

## 7. Security relationship

Training-time safeagents is a defense-in-depth monitor. Breezy's authority model remains unchanged:

**Model / adapter proposes → Core policy evaluates → approval if required → durable dispatch record → Runner independently validates → result is journaled → verifier checks evidence.**

An adapter must never:
- receive broader permissions than its base model;
- approve its own tool calls;
- write directly to workspace or execute outside Runner;
- suppress audit records;
- declare its own output verified;
- replay uncertain operations after a crash.

Training environments should use disposable workspaces, synthetic secrets, network restrictions, strict time/resource limits, and a separate evaluation sandbox. Adversarial and prompt-injection tasks should be included, but reward functions must not teach the model to evade security controls.

## 8. Decision for Breezy

**Decision:** Adopt harness adaptation as a research direction, not a V1 requirement.

**Do now:** preserve structured, redacted, versioned mission telemetry and reliable verifiers as part of the core runtime. Those capabilities are independently valuable and create the evidence needed for later adaptation.

**Do later:** build a narrow Breezy-specific adapter experiment only after real mission data, a stable harness/tool protocol, reliable verifiers, and a cost-feasible training plan exist.

**Do not do:** download a third-party Pi/Hermes/OpenCode adapter and assume it is optimized for Breezy; weaken safety to improve benchmark scores; or begin expensive RL training before we can measure a repeatable harness-specific failure.

## 9. Sources

1. Hugging Face, “Introducing harness adapters: adapt your favorite model to your harness to improve performance and cost,” 2026-11-20: https://huggingface.co/blog/harness-adapters-at-scale
2. Pi adapter model card: https://huggingface.co/harness-hub/Qwen3.8-27B-pi-adapted
3. Hermes adapter model card: https://huggingface.co/harness-hub/Qwen3.8-27B-hermes-adapted
4. Super-adapter model card: https://huggingface.co/harness-hub/Qwen3.8-27B-super-adapter
5. Harness-adapters dataset: https://huggingface.co/datasets/harness-hub/harness-adapters
6. Safeagents plugin: https://huggingface.co/harness-hub/qwen-safeagents-plugin
