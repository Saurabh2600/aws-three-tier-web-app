# AWS Three-Tier Web Application

A React, Node.js and Amazon Aurora application deployed across two Availability Zones on AWS. The web, app and database tiers each have their own subnets and security group, the web and app tiers scale separately, and everything is monitored with CloudWatch.

The app itself is a small transactions page: add an amount and a description, and the row travels through every tier to the database and back. The focus of the project is the infrastructure around it.

![Architecture diagram: users reach an external load balancer, then NGINX web servers, an internal load balancer, Node.js app servers and an Aurora MySQL cluster, spread over two Availability Zones](docs/images/architecture.png)

## How a request flows

1. The browser reaches the **external load balancer** on port 80.
2. The load balancer forwards to an **NGINX** server in a public subnet, which serves the React build.
3. Calls to `/api/*` are proxied by NGINX to the **internal load balancer**, with the `/api` prefix removed.
4. The internal load balancer forwards to a **Node.js API** on port 4000 in a private subnet.
5. The API reads and writes the **Aurora MySQL** writer on port 3306. A reader in the second zone is ready to take over if the writer fails.

## What it demonstrates

| Area | How it is done |
| --- | --- |
| **High availability** | Two Availability Zones, a load balancer in front of each compute tier, one NAT gateway per zone, Aurora writer and reader |
| **Scaling** | An Auto Scaling group per tier with a target tracking policy at 60% average CPU |
| **Network isolation** | App and database tiers in private subnets, with security groups that only accept traffic from the tier in front |
| **Access control** | An IAM role instead of access keys, and Session Manager instead of SSH keys or a bastion host |
| **Secret handling** | Database credentials read from Secrets Manager at runtime, never stored in the code |
| **Monitoring** | CloudWatch agent, seven alarms, a dashboard, VPC Flow Logs, load balancer access logs and SNS email alerts |
| **Audit and threat detection** | CloudTrail, plus GuardDuty findings sent to email through EventBridge |

## Tech stack

| Layer | Technology |
| --- | --- |
| Web tier | React 18, NGINX, Amazon Linux 2023 on EC2 |
| App tier | Node.js 22, Express, PM2 on EC2 |
| Data tier | Amazon Aurora (MySQL-compatible) |
| Networking | VPC, public and private subnets, Internet Gateway, NAT gateways, Application Load Balancers |
| Operations | CloudWatch, SNS, Secrets Manager, Systems Manager, CloudTrail, GuardDuty, EventBridge |

## Screenshots

**The running application**

| Home page | Database page |
| --- | --- |
| ![Home page of the demo app](docs/images/app-home.png) | ![Database page showing one saved transaction](docs/images/app-db-demo.png) |

**Both load balancers active**

![Internal and external load balancers in the Active state](docs/images/load-balancers.png)

**Both Auto Scaling groups healthy**

![Web and app Auto Scaling groups, each with two of two instances healthy](docs/images/auto-scaling-groups.png)

**CloudWatch dashboard**

![Dashboard with CPU, request count, healthy hosts and database connections](docs/images/cloudwatch-dashboard.png)

More screenshots are in the [deployment](docs/deployment.md) and [monitoring and security](docs/monitoring-and-security.md) guides.

## Repository structure

```text
.
├── application-code/
│   ├── app-tier/            Node.js API
│   ├── web-tier/            React front end
│   └── nginx.conf           Web server and /api proxy settings
├── config/                  CloudWatch agent, IAM, S3 and EventBridge JSON
├── database/schema.sql      Database, table and one sample row
└── docs/
    ├── deployment.md        Full build, step by step
    ├── monitoring-and-security.md
    ├── troubleshooting.md
    ├── cleanup.md
    └── images/
```

## Deploy it on AWS

The full walkthrough is in **[docs/deployment.md](docs/deployment.md)**. In outline:

| Step | What you build |
| --- | --- |
| 1. Foundation | S3 bucket for the code, IAM role for the instances |
| 2. Network | VPC, six subnets, Internet Gateway, two NAT gateways, three route tables |
| 3. Security groups | Five groups, each allowing only the tier in front of it |
| 4. Database | Aurora cluster with writer and reader, credentials in Secrets Manager |
| 5. App tier | Configured instance, AMI, internal load balancer, Auto Scaling group |
| 6. Web tier | Configured instance, AMI, external load balancer, Auto Scaling group |
| 7. Operations | [Monitoring and security](docs/monitoring-and-security.md) |
| 8. Clean up | [Delete everything in the right order](docs/cleanup.md) |

> **Cost:** this is not a free-tier project. Expect somewhere around $0.60 to $0.70 an hour while everything is running, depending on the Aurora instance size. The NAT gateways, load balancers and database charge even when idle, so follow the [cleanup guide](docs/cleanup.md) when you finish.

## Run it locally

You need Node.js 22 and Docker. No AWS account is needed.

```bash
# 1. Database
docker run --name threetier-db -e MARIADB_ROOT_PASSWORD=localtest -p 3306:3306 -d mariadb:10.11
sleep 15   # give the database time to start
docker exec -i threetier-db mariadb -uroot -plocaltest < database/schema.sql

# 2. API, on http://localhost:4000
cd application-code/app-tier
npm ci
DB_HOST=127.0.0.1 DB_USER=root DB_PWD=localtest npm start

# 3. Front end, in a second terminal, on http://localhost:3000
cd application-code/web-tier
npm ci
npm start
```

## API

Through the load balancer, every path below starts with `/api`.

| Method | Path | JSON body | Purpose |
| --- | --- | --- | --- |
| GET | `/health` | | Health check for the target group |
| GET | `/transaction` | | List all transactions |
| POST | `/transaction` | `{"amount": 400, "desc": "groceries"}` | Add a transaction |
| DELETE | `/transaction` | | Delete all transactions |
| GET | `/transaction/id` | `{"id": 1}` | Get one transaction |
| DELETE | `/transaction/id` | `{"id": 1}` | Delete one transaction |

## Changes from the original sample

The application code started as the [AWS three-tier workshop sample](https://github.com/aws-samples/aws-three-tier-web-architecture-workshop). These are the changes made here:

- **The web tier builds again.** A fresh install pulled in a TypeScript version that React Scripts 5 cannot use, and the build stopped with `Environment key "jest/globals" is unknown`. The version is now pinned and a lock file is included.
- **SQL injection closed.** Queries use parameters instead of joining user input into the SQL text.
- **Database errors no longer stop the API.** Adding a row with a blank amount used to crash the Node.js process. Bad input now returns a 400, and database errors return a 500 and are logged.
- **Credentials come from Secrets Manager** when `DB_SECRET_ID` is set, or from environment variables for local use.
- **Dependencies updated.** The app tier uses `mysql2` and current Express 4, and moves from Node.js 16 to 22.
- **Smaller fixes.** A missing semicolon in `nginx.conf`, a front-end test that looked for text that was not on the page, and a proxy for local development.

## Possible next steps

- HTTPS on the external load balancer with a certificate from ACM, and AWS WAF in front of it
- The whole environment defined in CloudFormation or Terraform
- A pipeline that builds a new AMI and starts an instance refresh on each release
- Automatic rotation of the database password (the app reads the secret once, when it first connects)

## Credits and license

- Application code: [aws-samples/aws-three-tier-web-architecture-workshop](https://github.com/aws-samples/aws-three-tier-web-architecture-workshop), under the [MIT-0 license](LICENSE)
- Project design, monitoring and security steps, and screenshots: [K21 Academy](https://k21academy.com) AWS Three-Tier Web Application project
