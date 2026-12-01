import { useEffect, useState } from "react";

const plans = [
  {
    name: "Free",
    price: "$0",
    limit: "15 AI requests/day",
    description: "Explore VikoP AI and get started.",
    features: [
      "AI Chat",
      "Business Workspace",
      "CRM & Lead Management",
      "PDF AI within daily limit"
    ]
  },
  {
    name: "Pro",
    price: "$19",
    limit: "500 AI requests/day",
    description: "For freelancers and growing businesses.",
    features: [
      "Everything in Free",
      "Advanced Business AI tools",
      "CRM Pipeline",
      "Reminders",
      "Basic Sales Reports",
      "Web Search & PDF AI"
    ]
  },
  {
    name: "Business",
    price: "$49",
    limit: "2,000 AI requests/day",
    description: "For businesses with higher AI usage.",
    features: [
      "Everything in Pro",
      "Business Knowledge Base",
      "Business AI Context",
      "Advanced CRM workspace",
      "Higher AI usage capacity"
    ]
  },
  {
    name: "Business Plus",
    price: "$149",
    limit: "AI limit to be configured",
    description: "For teams and scaling companies.",
    featured: true,
    features: [
      "Everything in Business",
      "Employee Management",
      "Roles & Permissions",
      "Lead Assignment",
      "Advanced Sales Reports",
      "AI Automation",
      "Follow-up Reminders"
    ]
  },
  {
    name: "Premium",
    price: "$299",
    limit: "AI limit to be configured",
    description: "Advanced tools for multi-business operations.",
    features: [
      "Everything in Business Plus",
      "Multi-Business Management",
      "Advanced Analytics",
      "API & Webhooks",
      "Advanced Integrations",
      "Priority Support"
    ]
  }
];

export default function UpgradePlans({ token, onClose }) {
  const [currentPlan, setCurrentPlan] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;

    async function loadPlan() {
      try {
        const response = await fetch("/api/ai-quota", {
          headers: { Authorization: `Bearer ${token}` }
        });
        if (!response.ok) return;
        const data = await response.json();
        if (active) setCurrentPlan(data.plan || "free");
      } catch (error) {
        console.warn("Could not load current plan:", error);
      } finally {
        if (active) setLoading(false);
      }
    }

    loadPlan();
    return () => { active = false; };
  }, [token]);

  return (
    <div className="pricing-overlay" onClick={onClose}>
      <section
        className="pricing-modal upgrade-page"
        role="dialog"
        aria-modal="true"
        aria-label="VikoP AI subscription plans"
        onClick={event => event.stopPropagation()}
      >
        <div className="pricing-modal-header">
          <div>
            <span className="pricing-eyebrow">VIKOP AI MEMBERSHIP</span>
            <h2>Choose Your Plan</h2>
            <p>Simple monthly plans that grow with your business.</p>
            <small className="upgrade-current-plan">
              {loading
                ? "Checking your current plan..."
                : `Your current plan: ${currentPlan
                    ? currentPlan.charAt(0).toUpperCase() + currentPlan.slice(1)
                    : "Not available"}`}
            </small>
          </div>
          <button
            type="button"
            className="pricing-close"
            onClick={onClose}
            aria-label="Close upgrade page"
          >
            ×
          </button>
        </div>

        <div className="pricing-grid upgrade-pricing-grid">
          {plans.map(plan => {
            const isCurrent = currentPlan === plan.name.toLowerCase();

            return (
              <article
                className={`pricing-card${plan.featured ? " pricing-featured" : ""}`}
                key={plan.name}
              >
                {plan.featured && (
                  <div className="pricing-popular">MOST POPULAR</div>
                )}
                <span className="pricing-badge">{plan.name.toUpperCase()}</span>
                <h3>{plan.name}</h3>
                <div className="pricing-price">
                  {plan.price}<span>/month</span>
                </div>
                <p className="pricing-description">{plan.description}</p>
                <strong className="upgrade-limit">{plan.limit}</strong>
                <ul>
                  {plan.features.map(feature => (
                    <li key={feature}>{feature}</li>
                  ))}
                </ul>
                <button
                  type="button"
                  className={`pricing-plan-button ${isCurrent ? "pricing-secondary" : "pricing-primary"}`}
                  disabled
                >
                  {isCurrent ? "Current Plan" : "Coming Soon"}
                </button>
              </article>
            );
          })}
        </div>

        <p className="upgrade-footer">
          Monthly subscription checkout is coming soon. No payment or plan
          changes can be made from this page yet.
        </p>
      </section>
    </div>
  );
}
