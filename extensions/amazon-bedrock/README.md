# Noxil Amazon Bedrock Provider

Official Noxil provider plugin for Amazon Bedrock. It adds Bedrock model discovery, text generation, embeddings, and guardrail-aware provider routing for agents that use AWS-hosted models.

Install from Noxil:

```bash
noxil plugins install @noxil/amazon-bedrock-provider
```

Configure AWS credentials and region through your normal Noxil credential/profile setup, then select Bedrock models with the `amazon-bedrock/...` provider prefix.
