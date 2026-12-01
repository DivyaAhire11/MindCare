# MindCare College

A college mental-wellness support portal with role-based access for students, counsellors, and administrators. It supports appointment booking and management, counsellor availability, wellness resources, and account administration.

## Tech stack

- **Frontend:** HTML, CSS, JavaScript
- **Backend:** Java 21, Spring Boot
- **Database:** PostgreSQL 14+ with JDBC
- **Sessions:** Spring Session JDBC
- **Build:** Maven Wrapper

The Spring Boot server serves the frontend; no separate frontend server is needed.

## Run locally

**Requirements:** JDK 21 and PostgreSQL 14+.

1. Create a PostgreSQL database and run `db/schema.sql` once. Optionally run `db/sample_data.sql` for development demo data.
2. In PowerShell, create and edit the local environment file:

   ```powershell
   cd D:\MindBridge\backend
   Copy-Item .env.example .env
   # Edit .env and set DB_PASSWORD
   ```

3. Start the application:

   ```powershell
   .\mvnw.cmd "-Dmaven.repo.local=D:\MindCareMavenCache" spring-boot:run
   ```

   Open [http://localhost:8080](http://localhost:8080).

Run backend tests with:

```powershell
.\mvnw.cmd "-Dmaven.repo.local=D:\MindCareMavenCache" test
```

