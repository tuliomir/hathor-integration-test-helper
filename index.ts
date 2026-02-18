import { generateMultisigWallet } from "./src/wallet.service";
import { getSimpleWalletFromCache, initializeCache } from "./src/wallet.cache";
import { config } from "./src/config";

// Initialize wallet cache on startup
initializeCache();

Bun.serve({
  port: config.PORT,
  routes: {
    "/simpleWallet": {
      GET: () => {
        const start = performance.now();
        const wallet = getSimpleWalletFromCache();
        const genTime = performance.now() - start;
        return Response.json({ ...wallet, genTime });
      },
    },
    "/multisigWallet": {
      GET: (req) => {
        const start = performance.now();
        const url = new URL(req.url);
        const participantsParam = url.searchParams.get("participants");
        const numSignaturesParam = url.searchParams.get("numSignatures");

        // Validation
        if (!participantsParam || !numSignaturesParam) {
          return Response.json(
            {
              error:
                "Missing required query parameters: participants and numSignatures",
            },
            { status: 400 }
          );
        }

        const participants = parseInt(participantsParam, 10);
        const numSignatures = parseInt(numSignaturesParam, 10);

        if (isNaN(participants) || isNaN(numSignatures)) {
          return Response.json(
            { error: "participants and numSignatures must be valid numbers" },
            { status: 400 }
          );
        }

        if (participants < 1) {
          return Response.json(
            { error: "participants must be >= 1" },
            { status: 400 }
          );
        }

        if (numSignatures < 1) {
          return Response.json(
            { error: "numSignatures must be >= 1" },
            { status: 400 }
          );
        }

        if (numSignatures > participants) {
          return Response.json(
            { error: "numSignatures must be <= participants" },
            { status: 400 }
          );
        }

        const wallets = generateMultisigWallet(participants, numSignatures);
        const genTime = performance.now() - start;
        return Response.json({ wallets, genTime });
      },
    },
  },
  fetch(req) {
    return new Response("Not Found", { status: 404 });
  },
});

console.log(`Hathor Seed Generator running on http://localhost:${config.PORT}`);
