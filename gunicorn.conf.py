# Gunicorn configuration for app_3js

bind = "0.0.0.0:6952"
workers = 2
worker_class = "uvicorn.workers.UvicornWorker"
timeout = 120
keepalive = 5
errorlog = "/var/log/app_3js/gunicorn_error.log"
accesslog = "/var/log/app_3js/gunicorn_access.log"
loglevel = "info"
