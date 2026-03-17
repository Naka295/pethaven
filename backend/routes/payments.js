const router = require('express').Router();
const pool = require('../db/pool');
const { auth } = require('../middleware/auth');

// ─────────────────────────────────────────────────────────────────────────
//  STRIPE — Featured Listing Payment (requires US LLC setup)
// ─────────────────────────────────────────────────────────────────────────

// POST /api/payments/stripe/featured
// Creates a Stripe Checkout session to pay for a featured listing ($4.99/week)
router.post('/stripe/featured', auth, async (req, res) => {
  try {
    const stripe = require('stripe')(process.env.STRIPE_SECRET_KEY);
    const { pet_id } = req.body;

    const pet = await pool.query('SELECT id, name FROM pets WHERE id=$1 AND user_id=$2', [pet_id, req.user.id]);
    if (!pet.rows.length) return res.status(404).json({ error: 'Pet not found' });

    const session = await stripe.checkout.sessions.create({
      payment_method_types: ['card'],
      line_items: [{
        price_data: {
          currency: 'usd',
          product_data: { name: `Featured listing: ${pet.rows[0].name}`, description: '7-day featured placement on PetHaven' },
          unit_amount: 499, // $4.99
        },
        quantity: 1,
      }],
      mode: 'payment',
      success_url: `${process.env.CLIENT_URL}/payment/success?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${process.env.CLIENT_URL}/payment/cancelled`,
      metadata: { pet_id, user_id: req.user.id, type: 'featured_listing' },
    });

    // Log pending payment
    await pool.query(
      `INSERT INTO payments (user_id, payment_type, provider, provider_ref, amount, currency, status, metadata)
       VALUES ($1, 'featured_listing', 'stripe', $2, 4.99, 'USD', 'pending', $3)`,
      [req.user.id, session.id, JSON.stringify({ pet_id, session_id: session.id })]
    );

    res.json({ url: session.url });
  } catch (err) {
    console.error('Stripe error:', err.message);
    res.status(500).json({ error: 'Payment creation failed' });
  }
});

// POST /api/payments/stripe/webhook
router.post('/stripe/webhook', require('express').raw({ type: 'application/json' }), async (req, res) => {
  const stripe = require('stripe')(process.env.STRIPE_SECRET_KEY);
  const sig = req.headers['stripe-signature'];
  let event;
  try {
    event = stripe.webhooks.constructEvent(req.body, sig, process.env.STRIPE_WEBHOOK_SECRET);
  } catch {
    return res.status(400).send('Webhook signature failed');
  }

  if (event.type === 'checkout.session.completed') {
    const session = event.data.object;
    const { pet_id } = session.metadata;
    await pool.query('UPDATE pets SET is_featured=TRUE, updated_at=NOW() WHERE id=$1', [pet_id]);
    await pool.query(
      `UPDATE payments SET status='success' WHERE provider_ref=$1`,
      [session.id]
    );
  }
  res.json({ received: true });
});

// ─────────────────────────────────────────────────────────────────────────
//  IDRAM — Local Armenian payment for AMD transactions
// ─────────────────────────────────────────────────────────────────────────

// POST /api/payments/idram/init
// Generates an Idram payment form redirect for featured listing (2000 AMD ≈ $5)
router.post('/idram/init', auth, async (req, res) => {
  try {
    const crypto = require('crypto');
    const { pet_id } = req.body;
    const orderId = `PH-${Date.now()}-${req.user.id.slice(0,8)}`;
    const amount = '2000.00'; // AMD
    const secretKey = process.env.IDRAM_SECRET_KEY;
    const accountId = process.env.IDRAM_ACCOUNT_ID;

    // Idram HMAC signature
    const signStr = `${accountId}${orderId}${amount}${secretKey}`;
    const signature = crypto.createHash('md5').update(signStr).digest('hex').toUpperCase();

    await pool.query(
      `INSERT INTO payments (user_id, payment_type, provider, provider_ref, amount, currency, status, metadata)
       VALUES ($1, 'featured_listing', 'idram', $2, 2000, 'AMD', 'pending', $3)`,
      [req.user.id, orderId, JSON.stringify({ pet_id })]
    );

    // Return form data for client to POST to Idram
    res.json({
      action: 'https://banking.idram.am/Payment/GetPayment',
      fields: {
        EDP_LANGUAGE: 'EN',
        EDP_REC_ACCOUNT: accountId,
        EDP_DESCRIPTION: 'PetHaven Featured Listing',
        EDP_AMOUNT: amount,
        EDP_BILL_NO: orderId,
        EDP_CHECKSUM: signature,
      }
    });
  } catch (err) {
    console.error('Idram error:', err);
    res.status(500).json({ error: 'Payment init failed' });
  }
});

// POST /api/payments/idram/callback  (Idram posts here on success)
router.post('/idram/callback', async (req, res) => {
  try {
    const crypto = require('crypto');
    const { EDP_BILL_NO, EDP_REC_ACCOUNT, EDP_AMOUNT, EDP_CHECKSUM } = req.body;
    const secretKey = process.env.IDRAM_SECRET_KEY;
    const expected = crypto.createHash('md5')
      .update(`${EDP_REC_ACCOUNT}${EDP_AMOUNT}${EDP_BILL_NO}${secretKey}`)
      .digest('hex').toUpperCase();

    if (expected !== EDP_CHECKSUM) return res.status(400).send('Invalid checksum');

    const { rows } = await pool.query(
      `UPDATE payments SET status='success' WHERE provider_ref=$1 RETURNING metadata`,
      [EDP_BILL_NO]
    );
    if (rows.length && rows[0].metadata?.pet_id) {
      await pool.query('UPDATE pets SET is_featured=TRUE WHERE id=$1', [rows[0].metadata.pet_id]);
    }
    res.send('OK'); // Idram expects plain "OK"
  } catch (err) {
    res.status(500).send('Error');
  }
});

// ─────────────────────────────────────────────────────────────────────────
//  DONATIONS — Buy Me a Coffee + PayPal links
// ─────────────────────────────────────────────────────────────────────────

// GET /api/payments/donate
// Returns donation links/config for the frontend donate buttons
router.get('/donate', (req, res) => {
  res.json({
    buymeacoffee: {
      url: `https://www.buymeacoffee.com/${process.env.BUYMEACOFFEE_USERNAME || 'pethaven'}`,
      label: 'Buy us a coffee',
      amounts: [3, 5, 10],
    },
    paypal: {
      url: `https://www.paypal.com/donate/?hosted_button_id=${process.env.PAYPAL_DONATE_BUTTON_ID}`,
      label: 'Donate via PayPal',
    },
    // Direct card donation via Stripe
    stripe_donate_amounts: [3, 5, 10, 25],
  });
});

// POST /api/payments/stripe/donate  — creates a Stripe Checkout for donation
router.post('/stripe/donate', async (req, res) => {
  try {
    const stripe = require('stripe')(process.env.STRIPE_SECRET_KEY);
    const { amount = 5 } = req.body; // USD
    const session = await stripe.checkout.sessions.create({
      payment_method_types: ['card'],
      line_items: [{
        price_data: {
          currency: 'usd',
          product_data: { name: 'Support PetHaven 🐾', description: 'Keep PetHaven running & free' },
          unit_amount: Math.round(amount * 100),
        },
        quantity: 1,
      }],
      mode: 'payment',
      success_url: `${process.env.CLIENT_URL}/donate/thank-you`,
      cancel_url: `${process.env.CLIENT_URL}`,
    });
    await pool.query(
      `INSERT INTO payments (payment_type, provider, provider_ref, amount, currency, status)
       VALUES ('donation','stripe',$1,$2,'USD','pending')`,
      [session.id, amount]
    );
    res.json({ url: session.url });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to create donation session' });
  }
});

// GET /api/payments/history  — user payment history
router.get('/history', auth, async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT id, payment_type, provider, amount, currency, status, created_at
       FROM payments WHERE user_id=$1 ORDER BY created_at DESC`,
      [req.user.id]
    );
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;
