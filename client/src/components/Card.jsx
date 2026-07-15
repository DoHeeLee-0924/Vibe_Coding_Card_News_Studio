import './Card.css';

export default function Card({ icon, title, description, children }) {
  return (
    <section className="ui-card">
      <div className="ui-card-header">
        {icon && <span className="ui-card-icon">{icon}</span>}
        <div className="ui-card-heading">
          <h3>{title}</h3>
          {description && <p>{description}</p>}
        </div>
      </div>
      {children && <div className="ui-card-body">{children}</div>}
    </section>
  );
}
