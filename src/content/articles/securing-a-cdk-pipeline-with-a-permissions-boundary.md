---
title: Securing a CDK Pipeline with a Permissions Boundary
date: 2026-12-23
excerpt: OIDC removes long-lived AWS keys from GitHub, but a default CDK pipeline can still create an administrator role. This article reproduces that escalation, then closes it with a scoped execution policy and a permissions boundary.
draft: false
tags: ["aws", "cdk", "ci-cd", "security"]
---

Moving a pipeline to OIDC removes long-lived AWS keys from GitHub and limits which repo can assume the deploy role. It does not limit what a deployment can do inside the account.

By default, CDK deploys through a CloudFormation role with `AdministratorAccess`. A pipeline with a narrow role of its own can use that one to create a new administrator.

## The Problem

`cdk bootstrap` creates several IAM roles in the account. Two of them matter here:

| Role                    | Who uses it    | What it can do by default                             |
| ----------------------- | -------------- | ----------------------------------------------------- |
| `cdk-*-deploy-role-*`   | The CDK CLI    | Create and update stacks, and pass the execution role |
| `cdk-*-cfn-exec-role-*` | CloudFormation | `AdministratorAccess`, with no permissions boundary   |

AWS documents that default in its [CDK security guide](https://docs.aws.amazon.com/cdk/v2/guide/best-practices-security.html). The deploy role can't create an IAM role directly. It can give CloudFormation a template, and CloudFormation acts on that template as an administrator.

A pipeline's effective permissions therefore include those of any role it can pass, not only the ones attached to its own role.

## A Documented Breach

Google's [Cloud Threat Horizons Report for H1 2026](https://services.google.com/fh/files/misc/cloud_threat_horizons_report_h12026.pdf) describes a 2025 breach that used this kind of path:

1. A compromised npm package stole a developer's GitHub token.
2. The attacker used it to reach the victim's CI/CD and get temporary AWS credentials through OIDC.
3. Those credentials belonged to a CloudFormation deploy role.
4. The attacker deployed a stack that created a new role with `AdministratorAccess`.

It took less than 72 hours to go from a stolen token to AWS admin. The attacker then read S3 data and terminated production EC2 and RDS instances.

The credentials were short-lived, as OIDC intends. They were still valid long enough to deploy one stack.

## Reproducing the Escalation

Use a disposable sandbox account with a default `cdk bootstrap`. Do not run this in an account with real workloads.

This template creates the administrator role:

```yaml
# escalate.yaml
Resources:
  Escalated:
    Type: AWS::IAM::Role
    Properties:
      AssumeRolePolicyDocument:
        Version: "2012-10-17"
        Statement:
          - Effect: Allow
            Principal:
              AWS: !Ref AWS::AccountId
            Action: sts:AssumeRole
      ManagedPolicyArns:
        - arn:aws:iam::aws:policy/AdministratorAccess
```

Add a profile that assumes the CDK deploy role, so the test starts with only the pipeline's access:

```ini
# ~/.aws/config
[profile cdk-deploy]
role_arn = arn:aws:iam::111122223333:role/cdk-hnb659fds-deploy-role-111122223333-us-east-1
source_profile = sandbox-admin
region = us-east-1
```

Then deploy the template and pass CloudFormation the execution role:

```bash
EXEC_ROLE=arn:aws:iam::111122223333:role/cdk-hnb659fds-cfn-exec-role-111122223333-us-east-1

aws cloudformation deploy \
  --profile cdk-deploy \
  --stack-name escalation-test \
  --template-file escalate.yaml \
  --role-arn "$EXEC_ROLE" \
  --capabilities CAPABILITY_IAM
```

The account now has a new administrator role, created by an identity with no `iam:CreateRole` permission.

Delete the stack before continuing. Once the execution role is restricted, it won't have permission to remove this one:

```bash
aws cloudformation delete-stack --profile cdk-deploy --stack-name escalation-test
aws cloudformation wait stack-delete-complete --profile cdk-deploy --stack-name escalation-test
```

## What We're Building

The fix uses two policies with different jobs:

- **The execution policy** replaces `AdministratorAccess` on CDK's execution role. It limits what CloudFormation can create.
- **The app boundary** limits every role CloudFormation creates. Even if one of those roles has `AdministratorAccess` attached, it can't do more than the boundary allows.

Both are required. A Lambda stack has to create IAM roles, so the execution role needs `iam:CreateRole`. Without a boundary, that permission is enough to create an administrator.

A [permissions boundary](https://docs.aws.amazon.com/IAM/latest/UserGuide/access_policies_boundaries.html) grants nothing. It sets a ceiling. A role can only do what its policies and its boundary both allow.

## Writing the Guardrails

These policies live in a plain CloudFormation template, not in the CDK app. The pipeline must not be able to edit its own limits, so an administrator deploys this stack separately.

The example app is a stack named `OrdersApi` with one Lambda function and one DynamoDB table.

```yaml
# deploy-guardrails.yaml
Parameters:
  GitHubSubject:
    Type: String
    Description: Exact OIDC sub claim allowed to deploy

Resources:
  AppBoundary:
    Type: AWS::IAM::ManagedPolicy
    Properties:
      ManagedPolicyName: orders-app-boundary
      PolicyDocument:
        Version: "2012-10-17"
        Statement:
          - Sid: WriteLogs
            Effect: Allow
            Action:
              - logs:CreateLogGroup
              - logs:CreateLogStream
              - logs:PutLogEvents
            Resource: !Sub arn:aws:logs:${AWS::Region}:${AWS::AccountId}:log-group:/aws/lambda/OrdersApi-*
          - Sid: UseOrdersTables
            Effect: Allow
            Action:
              - dynamodb:BatchGetItem
              - dynamodb:BatchWriteItem
              - dynamodb:ConditionCheckItem
              - dynamodb:DeleteItem
              - dynamodb:DescribeTable
              - dynamodb:GetItem
              - dynamodb:PutItem
              - dynamodb:Query
              - dynamodb:Scan
              - dynamodb:UpdateItem
            Resource: !Sub arn:aws:dynamodb:${AWS::Region}:${AWS::AccountId}:table/OrdersApi-*

  ExecutionPolicy:
    Type: AWS::IAM::ManagedPolicy
    Properties:
      ManagedPolicyName: orders-cfn-execution
      PolicyDocument:
        Version: "2012-10-17"
        Statement:
          - Sid: ManageAppResources
            Effect: Allow
            Action:
              - lambda:*
              - dynamodb:*
            Resource:
              - !Sub arn:aws:lambda:${AWS::Region}:${AWS::AccountId}:function:OrdersApi-*
              - !Sub arn:aws:dynamodb:${AWS::Region}:${AWS::AccountId}:table/OrdersApi-*
          - Sid: ReadBootstrapAssets
            Effect: Allow
            Action: s3:GetObject
            Resource: !Sub arn:aws:s3:::cdk-hnb659fds-assets-${AWS::AccountId}-${AWS::Region}/*
          - Sid: ReadBootstrapVersion
            Effect: Allow
            Action: ssm:GetParameters
            Resource: !Sub arn:aws:ssm:${AWS::Region}:${AWS::AccountId}:parameter/cdk-bootstrap/hnb659fds/version
          - Sid: ReadAppRoles
            Effect: Allow
            Action:
              - iam:GetRole
              - iam:GetRolePolicy
              - iam:ListAttachedRolePolicies
              - iam:ListRolePolicies
              - iam:TagRole
              - iam:UntagRole
            Resource: !Sub arn:aws:iam::${AWS::AccountId}:role/OrdersApi-*
          - Sid: ChangeRolesInsideBoundary
            Effect: Allow
            Action:
              - iam:AttachRolePolicy
              - iam:CreateRole
              - iam:DeleteRole
              - iam:DeleteRolePolicy
              - iam:DetachRolePolicy
              - iam:PutRolePermissionsBoundary
              - iam:PutRolePolicy
              - iam:UpdateAssumeRolePolicy
            Resource: !Sub arn:aws:iam::${AWS::AccountId}:role/OrdersApi-*
            Condition:
              StringEquals:
                iam:PermissionsBoundary: !Ref AppBoundary
          - Sid: PassAppRolesToLambda
            Effect: Allow
            Action: iam:PassRole
            Resource: !Sub arn:aws:iam::${AWS::AccountId}:role/OrdersApi-*
            Condition:
              StringEquals:
                iam:PassedToService: lambda.amazonaws.com

  GitHubDeployRole:
    Type: AWS::IAM::Role
    Properties:
      RoleName: orders-github-deploy
      AssumeRolePolicyDocument:
        Version: "2012-10-17"
        Statement:
          - Effect: Allow
            Principal:
              Federated: !Sub arn:aws:iam::${AWS::AccountId}:oidc-provider/token.actions.githubusercontent.com
            Action: sts:AssumeRoleWithWebIdentity
            Condition:
              StringEquals:
                token.actions.githubusercontent.com:aud: sts.amazonaws.com
                token.actions.githubusercontent.com:sub: !Ref GitHubSubject
      Policies:
        - PolicyName: assume-cdk-roles
          PolicyDocument:
            Version: "2012-10-17"
            Statement:
              - Effect: Allow
                Action: sts:AssumeRole
                Resource:
                  - !Sub arn:aws:iam::${AWS::AccountId}:role/cdk-hnb659fds-deploy-role-${AWS::AccountId}-${AWS::Region}
                  - !Sub arn:aws:iam::${AWS::AccountId}:role/cdk-hnb659fds-file-publishing-role-${AWS::AccountId}-${AWS::Region}

Outputs:
  ExecutionPolicyArn:
    Value: !Ref ExecutionPolicy
  DeployRoleArn:
    Value: !GetAtt GitHubDeployRole.Arn
```

Four details matter most:

- **`iam:PermissionsBoundary` is enforced as a condition.** CloudFormation can only create or change a role if that role has `orders-app-boundary` attached.
- **There is no permission to remove or edit the boundary.** `iam:DeleteRolePermissionsBoundary` and `iam:CreatePolicyVersion` are missing on purpose. IAM denies anything that isn't explicitly allowed.
- **Everything is scoped to the `OrdersApi-` prefix.** CloudFormation uses the stack name as a prefix for generated names. That keeps the pipeline away from other functions and from existing roles that have no boundary.
- **`iam:PassRole` only works with Lambda.** The pipeline can't pass an app role to EC2 or another service.

`lambda:*` and `dynamodb:*` are still broad, but only on this app's resources. Listing every action CloudFormation might call makes for a fragile policy. The strict rules are on IAM actions and resource names, where the escalation happens.

## Applying Them in Order

Order matters if the app is already deployed. Add the boundary to its roles before restricting the execution role.

**1. Deploy the guardrails as an administrator.** This assumes the GitHub OIDC provider already exists in the account. If it doesn't, [set that up first](/articles/continuous-deployment-to-aws-with-github-actions-and-oidc).

```bash
aws cloudformation deploy \
  --profile sandbox-admin \
  --stack-name deploy-guardrails \
  --template-file deploy-guardrails.yaml \
  --capabilities CAPABILITY_NAMED_IAM \
  --parameter-overrides \
    "GitHubSubject=repo:my-org@123456/my-repo@456789:environment:production"
```

Check which subject format the repo uses. GitHub repos created after July 15, 2026 [include the owner and repo IDs](https://docs.github.com/en/actions/reference/security/oidc), as shown here. Older repos use `repo:my-org/my-repo:environment:production` unless they were renamed, transferred, or opted in.

**2. Set the boundary on the CDK stack and deploy it.**

```typescript
// bin/app.ts
import * as cdk from "aws-cdk-lib";
import { OrdersApiStack } from "../lib/orders-api-stack";

const app = new cdk.App();

new OrdersApiStack(app, "OrdersApi", {
  permissionsBoundary: cdk.PermissionsBoundary.fromName("orders-app-boundary"),
});
```

CDK adds the boundary to every role in the stack, including the ones that constructs create automatically:

```typescript
// lib/orders-api-stack.ts
import * as cdk from "aws-cdk-lib";
import * as dynamodb from "aws-cdk-lib/aws-dynamodb";
import * as lambda from "aws-cdk-lib/aws-lambda";
import { Construct } from "constructs";

export class OrdersApiStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props?: cdk.StackProps) {
    super(scope, id, props);

    const table = new dynamodb.Table(this, "Orders", {
      partitionKey: { name: "id", type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
    });

    const handler = new lambda.Function(this, "Handler", {
      runtime: lambda.Runtime.NODEJS_22_X,
      handler: "index.handler",
      code: lambda.Code.fromAsset("lambda"),
      environment: { TABLE_NAME: table.tableName },
    });

    table.grantReadWriteData(handler);
  }
}
```

**3. Bootstrap again with the new execution policy.**

```bash
npx cdk bootstrap aws://111122223333/us-east-1 \
  --profile sandbox-admin \
  --cloudformation-execution-policies \
    arn:aws:iam::111122223333:policy/orders-cfn-execution
```

This updates the existing bootstrap stack and replaces `AdministratorAccess` on the execution role.

**4. Point the workflow at the new role.**

```yaml
# .github/workflows/deploy.yml
name: Deploy

on:
  push:
    branches: [main]

permissions:
  id-token: write
  contents: read

jobs:
  deploy:
    runs-on: ubuntu-latest
    environment: production
    steps:
      - uses: actions/checkout@v4 # pin third-party actions to a commit SHA
      - uses: aws-actions/configure-aws-credentials@v4
        with:
          role-to-assume: arn:aws:iam::111122223333:role/orders-github-deploy
          aws-region: us-east-1
      - run: npm ci
      - run: npx cdk deploy OrdersApi --require-approval never
```

Restrict the `production` environment to the `main` branch in GitHub. The trust policy checks the environment name, so GitHub has to control which branches can use it.

The GitHub role can only assume two CDK roles: deploy and file publishing. Add the image publishing role for container image deployments. Add the lookup role only when CI needs lookups, because it carries AWS's `ReadOnlyAccess` policy.

## Testing the Guardrails

A successful deploy only shows that the policies allow normal work. Repeat the escalation to confirm that they block it, including attempts that account for the naming prefix and the boundary.

| Attempt                                             | Expected result                                                        |
| --------------------------------------------------- | ---------------------------------------------------------------------- |
| Same template, same stack name                      | Denied. The role name is outside the `OrdersApi-` prefix               |
| Stack renamed to `OrdersApi-escalation`             | Denied. The role has no boundary                                       |
| Renamed, with `orders-app-boundary` set on the role | The role is created, but it's capped at the app's log and table access |

The third attempt tests the boundary itself. The role has `AdministratorAccess` attached, but it can't list S3 buckets or create a user.

The policy simulator can check the second attempt without deploying anything:

```bash
aws iam simulate-principal-policy \
  --profile sandbox-admin \
  --policy-source-arn "$EXEC_ROLE" \
  --action-names iam:CreateRole \
  --resource-arns arn:aws:iam::111122223333:role/OrdersApi-escalation \
  --query "EvaluationResults[].EvalDecision"
```

The result should be `implicitDeny`. Run it again after any change to the guardrails.

## What This Doesn't Stop

This closes the path from the pipeline to account admin. It does not make a compromised pipeline harmless.

- **An attacker can still damage the app.** That includes the ability to ship bad code, read its table, or delete the stack. Use required reviewers on the GitHub environment, and keep backups the pipeline can't delete.
- **Other stacks can provide another path.** The CDK deploy role can update any stack in the account and region. If a stack was created with a more powerful service role, CloudFormation [keeps using that role](https://docs.aws.amazon.com/AWSCloudFormation/latest/UserGuide/using-iam-servicerole.html), even when the caller has no permission to pass it. Check for these stacks before relying on the guardrails.
- **The execution role is shared.** Every CDK app using the same bootstrap gets the same policy. A second bootstrap with its own qualifier separates the roles, but not the stacks.

Separate AWS accounts for production workloads address the last two. An account is a stronger boundary than a naming prefix.

## When Not to Use This

- **Throwaway sandboxes.** The default bootstrap is fine for an account with no real data and no access to other accounts.
- **Accounts shared by many unrelated CDK apps.** One execution policy has to cover every app, so it grows back toward admin access. Split the accounts first.
- **Stacks that change shape every week.** Each new AWS service needs a policy change from an administrator. That review is useful in production and slows down a prototype.

## The Takeaway

OIDC controls who can start a deployment. The CloudFormation execution role controls what that deployment can change, and CDK makes it an administrator by default.

Replace that default with a scoped policy, require a permissions boundary on every role the pipeline creates, and manage both policies outside the pipeline. Then repeat the escalation to confirm that it fails.
