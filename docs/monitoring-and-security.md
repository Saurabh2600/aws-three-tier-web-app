# Monitoring and security

- [CloudWatch agent](#cloudwatch-agent)
- [Alerts by email](#alerts-by-email)
- [Alarms](#alarms)
- [Dashboard](#dashboard)
- [Scaling policies](#scaling-policies)
- [Network, load balancer and database logs](#network-load-balancer-and-database-logs)
- [Audit and threat detection](#audit-and-threat-detection)

## CloudWatch agent

EC2 does not report memory, disk or application logs by itself. The agent adds them. Run this on the app instance and the web instance **before** creating their AMIs, so every instance launched later has it:

```bash
sudo dnf install -y amazon-cloudwatch-agent
sudo aws s3 cp s3://BUCKET_NAME/config/cloudwatch-agent.json /opt/aws/amazon-cloudwatch-agent/bin/config.json
sudo /opt/aws/amazon-cloudwatch-agent/bin/amazon-cloudwatch-agent-ctl \
  -a fetch-config -m ec2 -s \
  -c file:/opt/aws/amazon-cloudwatch-agent/bin/config.json
sudo systemctl enable amazon-cloudwatch-agent
```

The same [config file](../config/cloudwatch-agent.json) works on both tiers. Log files that don't exist on an instance are skipped.

| Log group | Contents |
| --- | --- |
| `/app/nodejs` | API output and errors |
| `/web/nginx-access` | Requests to NGINX |
| `/web/nginx-error` | NGINX errors |

## Alerts by email

In SNS, create a Standard topic named `ThreeTierApp-Alerts`, add an email subscription, and confirm it from your inbox. Check the spam folder if it doesn't arrive.

## Alarms

Each alarm notifies `ThreeTierApp-Alerts`.

| Alarm | Metric | Condition |
| --- | --- | --- |
| `AppTier-HighCPU` | CPUUtilization, `AppTierASG` | Above 70% for 2 periods of 5 minutes |
| `WebTier-HighCPU` | CPUUtilization, `WebServerASG` | Above 70% for 2 periods of 5 minutes |
| `ExternalALB-UnhealthyHosts` | UnHealthyHostCount, `web-tier-external-lb` | Above 0 |
| `InternalALB-UnhealthyHosts` | UnHealthyHostCount, `app-tier-internal-lb` | Above 0 |
| `ExternalALB-5xxErrors` | HTTPCode_Target_5XX_Count | Above 10 in 5 minutes |
| `Aurora-HighConnections` | DatabaseConnections | Above 80 |
| `Aurora-HighCPU` | CPUUtilization, Aurora writer | Above 75% |

![CloudWatch alarms](images/cloudwatch-alarms.png)

The `TargetTracking-...-AlarmLow` alarms are created by the scaling policies. They show **In alarm** on an idle system, which is normal: it means CPU is low enough to scale in.

## Dashboard

The `ThreeTierApp-Dashboard` has five widgets:

| Widget | Type | Shows |
| --- | --- | --- |
| CPUUtilization | Line | Both Auto Scaling groups and the Aurora writer |
| RequestCount | Line | Both load balancers |
| HealthyHostCount | Number | Both target groups |
| DatabaseConnections | Line | Aurora writer |
| Recent API errors | Logs table | The query below, on `/app/nodejs` |

```text
fields @timestamp, @message
| filter @message like /ERROR/
| sort @timestamp desc
| limit 20
```

![CloudWatch dashboard](images/cloudwatch-dashboard.png)

*Taken before the API errors table was added.*

## Scaling policies

On each Auto Scaling group, add a **target tracking** policy on average CPU utilization with a target of 60%. AWS adds instances when the average goes above the target and removes them when it falls. The maximum capacity must be higher than the desired capacity, or there is no room to scale out.

## Network, load balancer and database logs

**VPC Flow Logs.** On `threetierapp-vpc`, create a flow log for all traffic, sent to the CloudWatch log group `/vpc/threetierapp-flowlogs`.

**Load balancer access logs.** Create a log bucket in the same Region and apply [`config/alb-logs-bucket-policy.json`](../config/alb-logs-bucket-policy.json) with your bucket name and account ID. Then turn on access logs on each load balancer, with the prefix `alb-logs/external` or `alb-logs/internal`.

**Aurora.** Modify the writer and reader instances to turn on Enhanced Monitoring at 60 seconds. For query-level monitoring use CloudWatch Database Insights in Standard mode, which replaced the Performance Insights console in mid-2026.

## Audit and threat detection

**CloudTrail.** Create a trail named `ThreeTierApp-Trail` for all Regions, recording read and write management events to a new S3 bucket and to the log group `/cloudtrail/threetierapp`.

![The trail with logging turned on](images/cloudtrail.png)

**GuardDuty.** Turn it on in the console. It starts analysing CloudTrail events, flow logs and DNS logs without any agent.

![GuardDuty summary with no findings](images/guardduty.png)

**EventBridge.** Create a rule named `GuardDuty-Findings-Alert` with the pattern in [`config/guardduty-event-pattern.json`](../config/guardduty-event-pattern.json) and `ThreeTierApp-Alerts` as the target, so findings arrive by email.
