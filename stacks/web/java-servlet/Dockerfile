# Meet Hour starter kit: plain Jakarta Servlets + JSP on embedded Tomcat, one runnable jar. docker compose up (from the
# kit folder) builds and runs it on http://localhost:8080. Data: SQLite in /app/data (a volume in docker-compose.yml).
FROM maven:3.9-eclipse-temurin-21 AS build
WORKDIR /src
COPY pom.xml ./
RUN mvn -B -ntp -q dependency:go-offline
COPY src src
RUN mvn -B -ntp -q package -Dmaven.test.skip=true

FROM eclipse-temurin:21-jre-alpine
WORKDIR /app
RUN addgroup -S kit && adduser -S kit -G kit && mkdir -p /app/data && chown kit:kit /app/data
COPY --from=build /src/target/kit.jar ./kit.jar
# Read at runtime from the working directory: the kit's choices and the theme catalog (the pages, scripts, styles and
# theme photos are inside kit.jar).
COPY kit.config.json ./kit.config.json
COPY kit ./kit
USER kit
ENV PORT=8080 KIT_DB_PATH=/app/data/kit.sqlite
EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=3s --start-period=40s --retries=5 CMD wget -qO- http://127.0.0.1:8080/api/kit/health || exit 1
CMD ["java", "-XX:MaxRAMPercentage=75", "-jar", "kit.jar"]
