FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY . .
RUN DJANGO_SECRET_KEY=build-only python manage.py collectstatic --noinput

EXPOSE 8000
# Hosting platforms pass the port in $PORT; locally it is 8000.
CMD ["sh", "-c", "python manage.py migrate --noinput && python manage.py seed_currencies && daphne -b 0.0.0.0 -p ${PORT:-8000} config.asgi:application"]
