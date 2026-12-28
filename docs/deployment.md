# Deployment guide

Everything here is built in **us-east-1 (N. Virginia)** through the AWS console, with commands run on the instances through Session Manager. Values in `CAPITALS` are yours to replace.

**Before you start:** set a billing alarm, and choose a globally unique S3 bucket name such as `yourname-threetier-7391`.

1. [Foundation](#1-foundation)
2. [Network](#2-network)
3. [Security groups](#3-security-groups)
4. [Database](#4-database)
5. [App tier](#5-app-tier)
6. [Web tier](#6-web-tier)
7. [Test the application](#7-test-the-application)
8. [Release a code change](#8-release-a-code-change)

## 1. Foundation

### S3 bucket

Create a bucket called `BUCKET_NAME` and leave Block Public Access on. From the root of this repository, upload the code:

```bash
aws s3 sync application-code s3://BUCKET_NAME/ --exclude "*node_modules/*" --exclude "*build/*"
aws s3 cp database/schema.sql s3://BUCKET_NAME/database/schema.sql
aws s3 cp config/cloudwatch-agent.json s3://BUCKET_NAME/config/cloudwatch-agent.json
```

### IAM role

Create a role for the **EC2** use case named `ThreeTier-IAMRole` with these managed policies:

| Policy | Why |
| --- | --- |
| `AmazonSSMManagedInstanceCore` | Session Manager access, so no SSH keys are needed |
| `AmazonS3ReadOnlyAccess` | Download the application code |
| `CloudWatchAgentServerPolicy` | Send metrics and logs |

Then add an inline policy using [`config/iam-read-db-secret.json`](../config/iam-read-db-secret.json), with your account ID filled in. It allows the instances to read one secret and nothing else in Secrets Manager.

## 2. Network

Create a VPC named `threetierapp-vpc` with the range `10.0.0.0/16`, then these subnets:

| Subnet | Availability Zone | CIDR |
| --- | --- | --- |
| Public-Web-Subnet-AZ-1 | us-east-1a | 10.0.0.0/24 |
| Public-Web-Subnet-AZ-2 | us-east-1b | 10.0.1.0/24 |
| Private-App-Subnet-AZ-1 | us-east-1a | 10.0.2.0/24 |
| Private-App-Subnet-AZ-2 | us-east-1b | 10.0.3.0/24 |
| Private-DB-Subnet-AZ-1 | us-east-1a | 10.0.4.0/24 |
| Private-DB-Subnet-AZ-2 | us-east-1b | 10.0.5.0/24 |

![The six subnets in the VPC console](images/vpc-subnets.png)

Next:

1. Turn on **auto-assign public IPv4 address** for the two public subnets.
2. Create an Internet Gateway named `three-tier-igw` and attach it to the VPC.
3. Create two NAT gateways, `NAT-GW-AZ1` and `NAT-GW-AZ2`, one in each **public** subnet, each with an Elastic IP.
4. Create three route tables:

| Route table | Route for 0.0.0.0/0 | Associated subnets |
| --- | --- | --- |
| Public-Route-Table | `three-tier-igw` | Both public web subnets |
| Private-Route-Table-AZ1 | `NAT-GW-AZ1` | Private-App-Subnet-AZ-1 |
| Private-Route-Table-AZ2 | `NAT-GW-AZ2` | Private-App-Subnet-AZ-2 |

> Don't skip the third table. Without it, app instances in the second zone have no route out, so they can't reach Secrets Manager, CloudWatch or Session Manager.

## 3. Security groups

Create these in order, because each one refers to the group before it.

| Security group | Protects | Allows inbound |
| --- | --- | --- |
| `internet-facing-lb-sg` | External load balancer | HTTP 80 from anywhere |
| `WebTier-sg` | Web instances | HTTP 80 from `internet-facing-lb-sg` |
| `internal-lb-sg` | Internal load balancer | HTTP 80 from `WebTier-sg` |
| `Privateinstance-sg` | App instances | TCP 4000 from `internal-lb-sg` |
| `DB-sg` | Aurora | MySQL 3306 from `Privateinstance-sg` |

## 4. Database

1. In RDS, create a DB subnet group named `three-tier-db-subnet-group` with the two private DB subnets.
2. Create a database:

| Setting | Value |
| --- | --- |
| Engine | Aurora (MySQL compatible) |
| Template | Dev/Test |
| Credentials | Self managed, with a strong password of your own |
| Availability | Create a reader in a different Availability Zone |
| VPC and subnet group | `threetierapp-vpc`, `three-tier-db-subnet-group` |
| Public access | No |
| Security group | `DB-sg` |

3. Wait until the writer and the reader both show **Available**.

![Aurora cluster with a writer in us-east-1a and a reader in us-east-1b](images/aurora-cluster.png)

4. In Secrets Manager, store a new secret of type **Credentials for Amazon RDS database**. Enter the same user name and password, select the Aurora cluster, and name the secret `threetierapp/aurora/credentials`.

![The database secret in Secrets Manager](images/secrets-manager.png)

The API reads the host, user name and password from this secret. `DbConfig.js` stays blank, so there is nothing sensitive to commit.

## 5. App tier

### Configure one instance

Launch an instance with Amazon Linux 2023, `t3.micro`, no key pair, `Private-App-Subnet-AZ-1`, `Privateinstance-sg` and the `ThreeTier-IAMRole` instance profile. Connect with Session Manager:

```bash
sudo -su ec2-user
cd ~
ping -c 3 8.8.8.8        # confirms the NAT gateway route works
```

Create the database and table, using the cluster's **writer** endpoint:

```bash
sudo dnf install -y mariadb105
aws s3 cp s3://BUCKET_NAME/database/schema.sql .
mysql -h WRITER_ENDPOINT -u DB_USERNAME -p < schema.sql
```

Install Node.js and PM2, then start the API:

```bash
curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.3/install.sh | bash
source ~/.bashrc
nvm install 22
npm install -g pm2

aws s3 cp s3://BUCKET_NAME/app-tier/ app-tier --recursive
cd app-tier
npm ci --omit=dev
DB_SECRET_ID=threetierapp/aurora/credentials AWS_REGION=us-east-1 pm2 start index.js
```

Check both endpoints:

```bash
curl http://localhost:4000/health        # "This is the health check"
curl http://localhost:4000/transaction   # {"result":[{"id":1,"amount":400,"description":"groceries"}]}
```

Make the API start on boot. `pm2 startup` prints a `sudo` command, which you need to copy and run before `pm2 save`:

```bash
pm2 startup
pm2 save
```

Install the CloudWatch agent now so it is part of the image. The commands are in [Monitoring and security](monitoring-and-security.md#cloudwatch-agent).

### Image, load balancer and scaling

1. Create an AMI from the instance, named `AppTierImage`.
2. Create a target group `AppTierTargetGroup`: instances, HTTP **4000**, health check path `/health`.
3. Create an Application Load Balancer `app-tier-internal-lb`: scheme **internal**, both private app subnets, `internal-lb-sg`, listener HTTP 80 to `AppTierTargetGroup`.
4. Create a launch template `App-Tier-LaunchTemplate` with the AMI, `t3.micro`, `Privateinstance-sg` and the `ThreeTier-IAMRole` instance profile.
5. Create an Auto Scaling group `AppTierASG` with that template, both private app subnets and `AppTierTargetGroup`. Set desired 2, minimum 2, maximum 4, and turn on Elastic Load Balancing health checks.

Wait until `AppTierTargetGroup` shows two healthy targets before you continue.

## 6. Web tier

### Configure one instance

Launch an instance with Amazon Linux 2023, `t3.micro`, no key pair, `Public-Web-Subnet-AZ-1`, a public IP, `WebTier-sg` and the `ThreeTier-IAMRole` instance profile. Connect with Session Manager and build the front end:

```bash
sudo -su ec2-user
cd ~
curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.3/install.sh | bash
source ~/.bashrc
nvm install 22

aws s3 cp s3://BUCKET_NAME/web-tier/ web-tier --recursive
cd web-tier
npm ci
npm run build
```

Install NGINX and point it at the internal load balancer. Replace `INTERNAL_LB_DNS` with the DNS name of `app-tier-internal-lb`:

```bash
sudo dnf install -y nginx
sudo cp /etc/nginx/nginx.conf /etc/nginx/nginx.conf.bak
sudo aws s3 cp s3://BUCKET_NAME/nginx.conf /etc/nginx/nginx.conf
sudo sed -i 's/\[REPLACE-WITH-INTERNAL-LB-DNS\]/INTERNAL_LB_DNS/' /etc/nginx/nginx.conf

# Let the nginx user read the build folder
chmod o+x /home/ec2-user
chmod -R o+rX /home/ec2-user/web-tier

sudo nginx -t
sudo systemctl enable --now nginx
```

Check it on the instance:

```bash
curl http://localhost/health
curl http://localhost/api/transaction
```

Install the [CloudWatch agent](monitoring-and-security.md#cloudwatch-agent) here too.

### Image, load balancer and scaling

1. Create an AMI named `WebServerImage`.
2. Create a target group `WebTierTargetGroup`: instances, HTTP **80**, health check path `/health`.
3. Create an Application Load Balancer `web-tier-external-lb`: scheme **internet-facing**, both public subnets, `internet-facing-lb-sg`, listener HTTP 80 to `WebTierTargetGroup`.
4. Create a launch template `WebServerLaunchTemplate` with the AMI, `t3.micro`, `WebTier-sg` and the `ThreeTier-IAMRole` instance profile.
5. Create an Auto Scaling group `WebServerASG` with that template, both public subnets and `WebTierTargetGroup`. Set desired 2, minimum 2, maximum 4, and turn on Elastic Load Balancing health checks.

![Both Auto Scaling groups with healthy instances](images/auto-scaling-groups.png)

*This screenshot was taken with the maximum still at 2. It needs to be higher than the minimum for the scaling policies to add instances.*

## 7. Test the application

Open the DNS name of `web-tier-external-lb` with `http://` at the front, because there is no HTTPS listener. Open the menu, choose **DB Demo**, and add a row. If it appears with an ID, all three tiers are working.

![Database page with one saved transaction](images/app-db-demo.png)

You can stop the two instances you configured by hand. The Auto Scaling groups now run their own copies.

Next, set up [monitoring and security](monitoring-and-security.md).

## 8. Release a code change

1. Upload the changed code to S3.
2. Start the instance you configured by hand, download the code again and rebuild or restart it.
3. Create a new AMI, and a new version of the launch template that uses it.
4. On the Auto Scaling group, select the new version and start an **instance refresh** with a minimum healthy percentage of 50. Instances are replaced a few at a time, so the site stays up.
