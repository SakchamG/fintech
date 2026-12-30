# RecoverAI Synthetic Case Study #01: Multi-Hop Mule Ring
In synthetic benchmark scenarios (PaySim / AMLSim), fraud rings frequently route funds from a victim account through an intermediate Mule Hub, split across 4 mule accounts, and consolidate at an exit cash-out node.
Recommended investigative steps:
1. Reconstruct chronological multi-hop paths (t_0 <= t_1 <= t_2).
2. Rank accounts with remaining observed net balance and high dissipation risk.
3. Cross-check SHAP feature drivers (balance drain ratio, zero prior destination balance) before recommending hold actions.
