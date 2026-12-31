# Meet Hour starter kit: Spring Boot web app + kit API. docker compose up (from the kit folder) builds and runs it on
# http://localhost:8080. Data: a JSON file in /app/data (a volume in docker-compose.yml).
FROM eclipse-temurin:21-jdk-alpine AS build
WORKDIR /src
COPY .mvn .mvn
COPY mvnw pom.xml ./
RUN sh ./mvnw -B -ntp -q dependency:go-offline
COPY src src
RUN sh ./mvnw -B -ntp -q package -DskipTests

FROM eclipse-temurin:21-jre-alpine
WORKDIR /app
RUN addgroup -S kit && adduser -S kit -G kit && mkdir -p /app/data && chown kit:kit /app/data
COPY --from=build /src/target/kit.jar ./kit.jar
# Read at runtime from the working directory: the kit's choices, the theme catalog and the 22 theme photos.
COPY kit.config.json ./kit.config.json
COPY kit ./kit
COPY public ./public
USER kit
ENV PORT=8080
EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=3s --start-period=40s --retries=5 CMD wget -qO- http://127.0.0.1:8080/api/kit/health || exit 1
CMD ["java", "-XX:MaxRAMPercentage=75", "-jar", "kit.jar"]
