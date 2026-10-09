import hashlib
import json
from backend import replay_ai
from backend.repair_ai import CompatibleProvider


def test_fixed_saved_online_replay_never_loads_credentials_or_calls_provider(monkeypatch):
    monkeypatch.setattr(CompatibleProvider,'from_env',lambda: (_ for _ in ()).throw(AssertionError('Replay must not load credentials')))
    saved_before=replay_ai.SAVED.read_bytes(); dataset_before=replay_ai.DATASET.read_bytes()
    report=replay_ai.replay()
    assert report['samples']==24 and report['new_model_calls']==report['new_token_cost']==0
    assert report['model_raw_unchanged']
    assert replay_ai.SAVED.read_bytes()==saved_before and replay_ai.DATASET.read_bytes()==dataset_before
    assert report['dataset_checkout_sha256']==hashlib.sha256(dataset_before).hexdigest()
    assert report['totals']['model_raw']['matches']==dict(device=24,location=22,fault=20,status=17,missing=16,uncertain=23)
    assert report['totals']['after']['matches']==dict(device=24,location=24,fault=22,status=24,missing=22,uncertain=24)
    assert report['totals']['after']['submittability']==dict(valid_fields_confirmation_required=11,requires_user_edit=7,blocked_input=6)
    saved=json.loads(saved_before)
    assert len({r['response_id'] for r in saved['rows']})==24
    assert sum(r['usage']['total_tokens'] for r in saved['rows'])==8656  # Existing historical tokens, not this replay.
