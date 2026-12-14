"""Browser adapter. No telemetry span is active in a local replay."""


def get_current_span_id():
    return None
