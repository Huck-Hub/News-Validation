import styled from "styled-components";

const Loader = () => {
  return (
    <StyledWrapper aria-label="Loading" role="status">
      <div className="loader-ring">
        <span className="loader-arc loader-arc--top" />
        <span className="loader-arc loader-arc--right" />
        <span className="loader-arc loader-arc--bottom" />
      </div>
    </StyledWrapper>
  );
};

const StyledWrapper = styled.div`
  --loader-size: 58px;
  --loader-stroke: 7px;
  --loader-color: var(--text-strong);
  --loader-glow: rgba(255, 255, 255, 0.46);

  display: inline-flex;
  align-items: center;
  justify-content: center;

  .loader-ring {
    position: relative;
    width: var(--loader-size);
    height: var(--loader-size);
    border-radius: 50%;
    animation:
      loaderSpin 1.15s linear infinite,
      loaderBreathe 1.8s ease-in-out infinite;
    filter: drop-shadow(0 0 10px var(--loader-glow));
  }

  .loader-arc {
    position: absolute;
    inset: 0;
    border-radius: 50%;
    border: var(--loader-stroke) solid var(--color-transparent);
    border-top-color: var(--loader-color);
    transform: rotate(var(--arc-rotation));
  }

  .loader-arc::after {
    content: "";
    position: absolute;
    width: var(--loader-stroke);
    height: var(--loader-stroke);
    top: calc(var(--loader-stroke) * -1);
    left: 50%;
    border-radius: 50%;
    background: var(--loader-color);
    box-shadow: 0 0 12px var(--loader-glow);
    transform: translateX(-50%);
  }

  .loader-arc--top {
    --arc-rotation: 18deg;
  }

  .loader-arc--right {
    --arc-rotation: 138deg;
  }

  .loader-arc--bottom {
    --arc-rotation: 258deg;
  }

  @keyframes loaderSpin {
    to {
      transform: rotate(360deg);
    }
  }

  @keyframes loaderBreathe {
    0%,
    100% {
      opacity: 0.78;
      filter: drop-shadow(0 0 8px var(--loader-glow));
    }

    50% {
      opacity: 1;
      filter: drop-shadow(0 0 17px var(--loader-glow));
    }
  }
`;

export default Loader;
