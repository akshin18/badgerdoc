import os

# badgerdoc_common.helpers reads this at import time.
os.environ.setdefault("BADGERDOC_REST_API_RETRY_POLICY", "1000,2,3,5")
